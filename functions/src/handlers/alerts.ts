// Closing panic and other alerts.
import { canManage, LIMITS, paths, type AlertDoc } from '@awd/shared';
import { db, FieldValue } from '../lib/admin.js';
import { requireActiveCaller } from '../lib/access.js';
import { audit } from '../lib/audit.js';
import { callable } from '../lib/callable.js';
import { fail } from '../lib/errors.js';
import { managersOf, pushTo } from '../lib/push.js';

/** The officer cancels a panic they pressed by mistake (within the cancel window, plus a little slack for slow signal). */
export const cancelAlert = callable('cancelAlert', async (input, c) => {
  const cid = c.claims.cid;
  const ref = db.doc(paths.siteDoc(cid, input.siteId, 'alerts', input.alertId));
  const snap = await ref.get();
  const a = snap.data() as AlertDoc | undefined;
  if (!a) fail('input/invalid', 'Alert not found.');
  if (a!.officerId !== c.uid) fail('perm/denied');
  if (a!.status !== 'open') return { ok: true };
  const ageMs = Date.now() - a!.serverAt.toMillis();
  if (ageMs > (LIMITS.panicCancelSeconds + 50) * 1000) {
    fail('state/conflict', 'Too late to cancel. Call your supervisor to let them know you are safe.');
  }
  await ref.update({ status: 'cancelled', cancelledAt: FieldValue.serverTimestamp() });
  const mgrs = await managersOf(cid, input.siteId);
  await pushTo(cid, mgrs, { title: 'Alert cancelled', body: `${a!.officerName} cancelled the alert (pressed by mistake).`, data: { alertId: input.alertId, siteId: input.siteId } });
  await audit(cid, { by: c.uid, action: 'alert.cancel', target: input.alertId, siteId: input.siteId });
  return { ok: true };
});

export const resolveAlert = callable('resolveAlert', async (input, c) => {
  if (!canManage(c.claims, input.siteId)) fail('perm/denied');
  const me = await requireActiveCaller(c);
  const cid = c.claims.cid;
  const ref = db.doc(paths.siteDoc(cid, input.siteId, 'alerts', input.alertId));
  const snap = await ref.get();
  const a = snap.data() as AlertDoc | undefined;
  if (!a) fail('input/invalid', 'Alert not found.');
  if (a!.status === 'resolved' || a!.status === 'cancelled') return { ok: true };
  const patch =
    input.status === 'acknowledged'
      ? { status: 'acknowledged', acknowledgedBy: me.name, acknowledgedAt: FieldValue.serverTimestamp() }
      : { status: 'resolved', resolvedBy: me.name, resolvedAt: FieldValue.serverTimestamp(), resolveNote: input.note };
  await ref.update(patch);
  await audit(cid, { by: c.uid, action: `alert.${input.status}`, target: input.alertId, siteId: input.siteId, detail: { note: input.note } });
  return { ok: true };
});
