// Starting, finishing and cancelling patrols; reading secure tags for registration.
import { paths, type TourDoc, type TourRunDoc } from '@awd/shared';
import { db, FieldValue, Timestamp } from '../lib/admin.js';
import { requireActiveCaller, requireManages, requireStaffOn } from '../lib/access.js';
import { audit } from '../lib/audit.js';
import { callable } from '../lib/callable.js';
import { SUN_FILE_KEY, SUN_META_KEY, secretValue } from '../lib/env.js';
import { fail } from '../lib/errors.js';
import { parseKey, verifySun } from '../lib/sun.js';
import { canManage } from '@awd/shared';
import { finishOutcome } from '../logic/run.js';

export const startRun = callable('startRun', async (input, c) => {
  requireStaffOn(c, input.siteId);
  const me = await requireActiveCaller(c);
  const cid = c.claims.cid;
  const tourSnap = await db.doc(paths.siteDoc(cid, input.siteId, 'tours', input.tourId)).get();
  const tour = tourSnap.data() as TourDoc | undefined;
  if (!tour || tour.siteId !== input.siteId || !tour.active) fail('input/invalid', 'This tour is not available.');

  const runs = db.collection(paths.siteSub(cid, input.siteId, 'tourRuns'));
  const runRef = runs.doc(input.clientId); // the phone's id: tapping Start twice can't make two patrols
  return db.runTransaction(async (tx) => {
    const existing = await tx.get(runRef);
    if (existing.exists) return { runId: runRef.id };
    const open = await tx.get(runs.where('officerId', '==', c.uid).where('status', '==', 'in_progress').limit(1));
    if (!open.empty) fail('state/conflict', 'Finish or cancel your current patrol first.');
    const now = Date.now();
    const run: Omit<TourRunDoc, 'startedAt' | 'dueAt'> & Record<string, unknown> = {
      siteId: input.siteId,
      tourId: input.tourId,
      tourName: tour!.name,
      officerId: c.uid,
      officerName: me.name,
      status: 'in_progress',
      checkpointIds: tour!.checkpointIds,
      scannedIds: [],
      missed: [],
      ordered: tour!.ordered,
      total: tour!.checkpointIds.length,
      scannedCount: 0,
      startedAt: Timestamp.fromMillis(now),
      dueAt: Timestamp.fromMillis(now + tour!.allowedMin * 60_000)
    };
    tx.create(runRef, run);
    return { runId: runRef.id };
  });
});

export const finishRun = callable('finishRun', async (input, c) => {
  const cid = c.claims.cid;
  const ref = db.doc(paths.siteDoc(cid, input.siteId, 'tourRuns', input.runId));
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const run = snap.data() as TourRunDoc | undefined;
    if (!run) fail('input/invalid', 'Patrol not found.');
    const mine = run!.officerId === c.uid;
    if (!mine && !canManage(c.claims, input.siteId)) fail('perm/denied');
    if (run!.status !== 'in_progress') {
      return { status: run!.status === 'completed' ? 'completed' : 'incomplete', missed: run!.missed ?? [] } as const;
    }
    const out = finishOutcome(run!);
    // store names, not ids, so reports stay readable if a checkpoint is renamed later
    const cpSnaps = await Promise.all(out.missed.map((id) => tx.get(db.doc(paths.siteDoc(cid, input.siteId, 'checkpoints', id)))));
    const missedNames = cpSnaps.map((s, i) => String(s.get('name') ?? out.missed[i]));
    tx.update(ref, {
      status: out.status,
      missed: missedNames,
      finishedAt: FieldValue.serverTimestamp(),
      ...(input.note ? { note: input.note } : {}),
      ...(!mine ? { closedBy: c.uid } : {})
    });
    return { status: out.status, missed: missedNames };
  });
});

export const cancelRun = callable('cancelRun', async (input, c) => {
  const cid = c.claims.cid;
  const ref = db.doc(paths.siteDoc(cid, input.siteId, 'tourRuns', input.runId));
  const snap = await ref.get();
  const run = snap.data() as TourRunDoc | undefined;
  if (!run) fail('input/invalid', 'Patrol not found.');
  if (run!.officerId !== c.uid && !canManage(c.claims, input.siteId)) fail('perm/denied');
  if (run!.status !== 'in_progress') fail('state/conflict', 'That patrol is already closed.');
  await ref.update({ status: 'cancelled', finishedAt: FieldValue.serverTimestamp(), note: input.reason, closedBy: c.uid });
  await audit(cid, { by: c.uid, action: 'run.cancel', target: input.runId, siteId: input.siteId, detail: { reason: input.reason } });
  return { ok: true };
});

/** Supervisor taps a secure tag while setting up a checkpoint: returns its serial after proving it's genuine. */
export const decodeSunTag = callable(
  'decodeSunTag',
  async (input, c) => {
    requireManages(c, input.siteId);
    const meta = parseKey(secretValue(SUN_META_KEY));
    const file = parseKey(secretValue(SUN_FILE_KEY));
    if (!meta || !file) fail('state/conflict', 'Secure tag keys are not set up yet. See the setup guide (SUN_META_KEY / SUN_FILE_KEY).');
    const r = verifySun(input.picc, input.cmac, meta!, file!);
    if (!r.valid) fail('input/invalid', "This tag couldn't be verified. Check it was programmed with your company's keys.");
    return { tagUid: r.tagUid, counter: r.counter };
  },
  { secrets: ['SUN_META_KEY', 'SUN_FILE_KEY'] }
);

export { requireStaffOn };
