// Creating and changing users. Only these functions write user profiles, so tokens never drift from profiles.
import { paths, type CreateUserInput, type UserDoc } from '@awd/shared';
import { randomInt } from 'node:crypto';
import { auth, db, FieldValue } from '../lib/admin.js';
import { canManageUser, getUser, isCompanyWide, requireRole } from '../lib/access.js';
import { audit } from '../lib/audit.js';
import { callable, type Caller } from '../lib/callable.js';
import { applyClaims, refreshSiteTeams } from '../lib/claims.js';
import { APP_URL } from '../lib/env.js';
import { fail } from '../lib/errors.js';
import { esc, shell } from '../lib/format.js';
import { queueMail } from '../lib/mail.js';
import { hashPin, isWeakPin } from '../lib/pin.js';

/** Supervisors may only create officers for their own properties; admins/managers anyone (managers can't make admins). */
function checkCanCreate(c: Caller, target: Pick<UserDoc, 'role' | 'siteIds'>) {
  if (!canManageUser(c, target)) fail('perm/denied');
}

async function checkSitesExist(cid: string, siteIds: string[]) {
  const snaps = await Promise.all(siteIds.map((s) => db.doc(paths.site(cid, s)).get()));
  if (snaps.some((s) => !s.exists)) fail('input/invalid', 'One of the properties does not exist.');
}

async function sendInvite(cid: string, email: string, name: string) {
  const link = await auth.generatePasswordResetLink(email, { url: APP_URL.value() });
  await queueMail({
    cid,
    to: [email],
    subject: 'Your Apex Watch Dogs account',
    html: shell(
      'Welcome to Apex Watch Dogs',
      `<p>Hi ${esc(name)},</p><p>An account was created for you. Tap the button to choose your password, then sign in at
       <a href="${esc(APP_URL.value())}">${esc(APP_URL.value())}</a>.</p>
       <p><a href="${esc(link)}" style="display:inline-block;background:#C8102E;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:bold">Set my password</a></p>
       <p style="color:#6b7280;font-size:12px">If you weren't expecting this, you can ignore this email.</p>`
    )
  });
}

async function createUserCore(c: Caller, input: CreateUserInput): Promise<string> {
  const cid = c.claims.cid;
  checkCanCreate(c, input);
  await checkSitesExist(cid, input.siteIds);
  const now = FieldValue.serverTimestamp();
  const base = {
    name: input.name,
    role: input.role,
    siteIds: input.siteIds,
    active: true,
    cv: 1,
    createdAt: now,
    updatedAt: now,
    createdBy: c.uid,
    ...(input.phone ? { phone: input.phone } : {})
  };

  if (input.loginType === 'pin') {
    if (isWeakPin(input.pin)) fail('input/invalid', 'Pick a harder PIN (no 111111 or 123456).');
    const empRef = db.doc(paths.employeeIndex(cid, input.employeeId));
    if ((await empRef.get()).exists) fail('state/conflict', `Employee ID ${input.employeeId} is already used.`);
    const rec = await auth.createUser({ displayName: input.name });
    const uid = rec.uid;
    try {
      await db.runTransaction(async (tx) => {
        if ((await tx.get(empRef)).exists) fail('state/conflict', `Employee ID ${input.employeeId} is already used.`);
        tx.create(empRef, { uid });
        tx.set(db.doc(paths.user(cid, uid)), { ...base, loginType: 'pin', employeeId: input.employeeId });
        tx.set(db.doc(paths.pinCredential(cid, uid)), { hash: await hashPin(input.pin, uid), failedCount: 0 });
      });
    } catch (e) {
      await auth.deleteUser(uid).catch(() => {});
      throw e;
    }
    await applyClaims(cid, uid, input.role, input.siteIds, 1);
    return uid;
  }

  let rec;
  try {
    rec = await auth.createUser({ email: input.email, displayName: input.name, ...(input.tempPassword ? { password: input.tempPassword } : {}) });
  } catch (e) {
    if (String((e as { code?: string }).code).includes('email-already-exists')) fail('state/conflict', 'That email already has an account.');
    throw e;
  }
  await db.doc(paths.user(cid, rec.uid)).set({ ...base, loginType: 'email', email: input.email });
  await applyClaims(cid, rec.uid, input.role, input.siteIds, 1);
  if (!input.tempPassword) await sendInvite(cid, input.email, input.name);
  return rec.uid;
}

export const createUser = callable('createUser', async (input, c) => {
  requireRole(c, ['admin', 'manager', 'supervisor']);
  const uid = await createUserCore(c, input);
  await refreshSiteTeams(c.claims.cid, input.siteIds);
  await audit(c.claims.cid, { by: c.uid, action: 'user.create', target: uid, detail: { role: input.role, siteIds: input.siteIds } });
  return { uid };
});

export const inviteClient = callable('inviteClient', async (input, c) => {
  requireRole(c, ['admin', 'manager']);
  const uid = await createUserCore(c, { loginType: 'email', role: 'client', name: input.name, email: input.email, siteIds: input.siteIds, active: true });
  await audit(c.claims.cid, { by: c.uid, action: 'client.invite', target: uid, detail: { siteIds: input.siteIds } });
  return { uid };
});

export const updateUser = callable('updateUser', async (input, c) => {
  requireRole(c, ['admin', 'manager', 'supervisor']);
  const cid = c.claims.cid;
  const u = await getUser(cid, input.uid);
  if (!u) fail('input/invalid', 'User not found.');
  if (!canManageUser(c, u!)) fail('perm/denied');
  if (input.uid === c.uid && (input.role || input.active === false)) fail('perm/denied', "You can't change your own role or turn yourself off.");

  const role = input.role ?? u!.role;
  const siteIds = input.siteIds ?? u!.siteIds;
  if (!canManageUser(c, { role, siteIds })) fail('perm/denied');
  const removedSites = u!.siteIds.filter((s) => !siteIds.includes(s));
  if ((removedSites.length || input.active === false) && !input.reason) {
    fail('input/invalid', 'Give a reason when removing someone from a property or turning them off.');
  }
  if (role === 'officer' && siteIds.length !== 1) fail('input/invalid', 'Officers are locked to exactly one post.');
  await checkSitesExist(cid, siteIds);

  const accessChanged = role !== u!.role || siteIds.join() !== u!.siteIds.join();
  const cv = (u!.cv ?? 1) + (accessChanged ? 1 : 0);
  const patch: Record<string, unknown> = { role, siteIds, cv, updatedAt: FieldValue.serverTimestamp() };
  if (input.name) patch.name = input.name;
  if (input.phone !== undefined) patch.phone = input.phone ?? FieldValue.delete();
  if (input.active !== undefined) patch.active = input.active;
  await db.doc(paths.user(cid, input.uid)).update(patch);

  if (accessChanged) {
    await applyClaims(cid, input.uid, role, siteIds, cv);
    if (removedSites.length) await auth.revokeRefreshTokens(input.uid);
  }
  if (input.active === true && !u!.active) {
    await auth.updateUser(input.uid, { disabled: false });
    await db.doc(paths.disabled(cid, input.uid)).delete();
  }
  if (input.active === false && u!.active) await disable(cid, input.uid, input.reason ?? '', c.uid);
  if (input.name) await auth.updateUser(input.uid, { displayName: input.name });

  await refreshSiteTeams(cid, [...u!.siteIds, ...siteIds]);
  await audit(cid, { by: c.uid, action: 'user.update', target: input.uid, detail: { ...patch, reason: input.reason, cv: undefined, updatedAt: undefined } });
  return { ok: true };
});

async function disable(cid: string, uid: string, reason: string, by: string) {
  await db.doc(paths.disabled(cid, uid)).set({ at: FieldValue.serverTimestamp(), reason, by });
  await auth.updateUser(uid, { disabled: true });
  await auth.revokeRefreshTokens(uid);
}

export const deactivateUser = callable('deactivateUser', async (input, c) => {
  requireRole(c, ['admin', 'manager', 'supervisor']);
  const cid = c.claims.cid;
  const u = await getUser(cid, input.uid);
  if (!u) fail('input/invalid', 'User not found.');
  if (!canManageUser(c, u!) || input.uid === c.uid) fail('perm/denied');
  await db.doc(paths.user(cid, input.uid)).update({ active: false, updatedAt: FieldValue.serverTimestamp() });
  await disable(cid, input.uid, input.reason, c.uid);
  await refreshSiteTeams(cid, u!.siteIds);
  await audit(cid, { by: c.uid, action: 'user.deactivate', target: input.uid, detail: { reason: input.reason } });
  return { ok: true };
});

export const setPin = callable('setPin', async (input, c) => {
  requireRole(c, ['admin', 'manager', 'supervisor']);
  const cid = c.claims.cid;
  const u = await getUser(cid, input.uid);
  if (!u || u.loginType !== 'pin') fail('input/invalid', 'This user does not sign in with a PIN.');
  if (!canManageUser(c, u!)) fail('perm/denied');
  if (isWeakPin(input.pin)) fail('input/invalid', 'Pick a harder PIN (no 111111 or 123456).');
  await db.doc(paths.pinCredential(cid, input.uid)).set(
    { hash: await hashPin(input.pin, input.uid), failedCount: 0, lockedUntil: FieldValue.delete(), legacyEmail: FieldValue.delete(), setAt: Date.now() },
    { merge: true }
  );
  await auth.revokeRefreshTokens(input.uid);
  await audit(cid, { by: c.uid, action: 'pin.reset', target: input.uid });
  return { ok: true };
});

export const registerPushToken = callable('registerPushToken', async (input, c) => {
  const ref = db.doc(paths.user(c.claims.cid, c.uid));
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) fail('perm/denied');
    const tokens = ((snap.get('fcmTokens') as string[] | undefined) ?? []).filter((t) => t !== input.token);
    tokens.push(input.token);
    tx.update(ref, { fcmTokens: tokens.slice(-5) }); // keep the 5 newest phones
  });
  return { ok: true };
});

/** A random 6-digit PIN that isn't weak (used by setup/migration scripts too). */
export function randomPin(): string {
  for (;;) {
    const p = String(randomInt(0, 1_000_000)).padStart(6, '0');
    if (!isWeakPin(p)) return p;
  }
}

export { isCompanyWide };
