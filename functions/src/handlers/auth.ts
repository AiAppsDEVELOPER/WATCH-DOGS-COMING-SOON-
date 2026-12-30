// Officer sign-in: company code + Employee ID + PIN → a sign-in token.
// PINs are checked here against a hash the app can never read, with lockouts and rate limits,
// so nobody can guess PINs from outside (the v1 weakness).
import { LIMITS, paths, type PinSignInInput, type UserDoc } from '@awd/shared';
import type { CallableRequest } from 'firebase-functions/v2/https';
import { auth, db, FieldValue } from '../lib/admin.js';
import { audit } from '../lib/audit.js';
import { publicCallable } from '../lib/callable.js';
import { applyClaims } from '../lib/claims.js';
import { LEGACY_WEB_API_KEY } from '../lib/env.js';
import { fail } from '../lib/errors.js';
import { hashPin, verifyPin } from '../lib/pin.js';
import { hit } from '../lib/rateLimit.js';

interface PinCred {
  hash?: string;
  failedCount?: number;
  lockedUntil?: number;
  /** v1 accounts: the hidden email whose password was "awd-pin-" + PIN */
  legacyEmail?: string;
}

/** One-time upgrade for v1 officers: check their old PIN against the old login, then store a real hash. */
async function legacyCheck(email: string, pin: string): Promise<boolean> {
  const key = LEGACY_WEB_API_KEY.value();
  if (!key) return false;
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: `awd-pin-${pin}`, returnSecureToken: false })
  });
  return r.ok;
}

const clientIp = (req: CallableRequest) =>
  String(req.rawRequest.headers['x-forwarded-for'] ?? req.rawRequest.ip ?? 'unknown').split(',')[0]!.trim();

export const pinSignIn = publicCallable('pinSignIn', async (input: PinSignInInput, req) => {
  const windowMs = LIMITS.signInWindowMinutes * 60_000;
  const [okDevice, okIp] = await Promise.all([
    hit(`signin:dev:${input.deviceId}`, LIMITS.signInAttemptsPerWindow, windowMs),
    hit(`signin:ip:${clientIp(req)}`, LIMITS.signInAttemptsPerWindow * 3, windowMs)
  ]);
  if (!okDevice || !okIp) fail('auth/rate-limited');

  const codeSnap = await db.doc(paths.companyCode(input.companyCode)).get();
  const cid = codeSnap.get('cid') as string | undefined;
  if (!cid) fail('auth/bad-credentials');

  const empSnap = await db.doc(paths.employeeIndex(cid!, input.employeeId)).get();
  const uid = empSnap.get('uid') as string | undefined;
  if (!uid) fail('auth/bad-credentials');

  const credRef = db.doc(paths.pinCredential(cid!, uid!));
  const cred = ((await credRef.get()).data() ?? {}) as PinCred;
  if (cred.lockedUntil && cred.lockedUntil > Date.now()) fail('auth/locked');

  let ok = false;
  if (cred.hash) {
    ok = await verifyPin(input.pin, uid!, cred.hash);
  } else if (cred.legacyEmail) {
    ok = await legacyCheck(cred.legacyEmail, input.pin);
    if (ok) await credRef.set({ hash: await hashPin(input.pin, uid!), upgradedAt: Date.now() }, { merge: true });
  }

  if (!ok) {
    const failed = (cred.failedCount ?? 0) + 1;
    const lock = failed >= LIMITS.pinMaxFailures;
    await credRef.set(
      { failedCount: lock ? 0 : failed, ...(lock ? { lockedUntil: Date.now() + LIMITS.pinLockMinutes * 60_000 } : {}) },
      { merge: true }
    );
    if (lock) {
      await audit(cid!, { by: 'system', action: 'pin.locked', target: uid! });
      fail('auth/locked');
    }
    fail('auth/bad-credentials');
  }

  const userSnap = await db.doc(paths.user(cid!, uid!)).get();
  const user = userSnap.data() as UserDoc | undefined;
  if (!user || !user.active) fail('auth/inactive');

  await credRef.set({ failedCount: 0, lockedUntil: FieldValue.delete(), lastSignInAt: Date.now() }, { merge: true });

  // make sure the token carries this user's access (covers accounts moved over from v1)
  const record = await auth.getUser(uid!);
  const c = record.customClaims ?? {};
  if (c.cid !== cid || c.role !== user!.role || c.cv !== user!.cv) {
    await applyClaims(cid!, uid!, user!.role, user!.siteIds, user!.cv ?? 1);
  }

  const token = await auth.createCustomToken(uid!);
  await audit(cid!, { by: uid!, action: 'pin.signin', detail: { deviceId: input.deviceId } });
  return { token };
});
