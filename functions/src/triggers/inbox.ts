// Processes everything officers' phones drop in the inbox (works for items saved with no signal).
// The phone can only write the inbox item; this is the only place scans, reports and alerts are created.
import {
  buildReportValuesSchema,
  paths,
  photoPathsIn,
  storagePaths,
  zInboxItem,
  type AlertPayload,
  type CheckpointDoc,
  type InboxDoc,
  type InboxRejectReason,
  type ReportPayload,
  type ScanPayload,
  type SiteDoc,
  type TemplateVersionDoc,
  type TourRunDoc,
  type UserDoc
} from '@awd/shared';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { bucket, db, FieldValue, REGION, Timestamp } from '../lib/admin.js';
import { SUN_FILE_KEY, SUN_META_KEY, secretValue } from '../lib/env.js';
import { managersOf, pushTo } from '../lib/push.js';
import { parseKey, verifySun } from '../lib/sun.js';
import { decideScan } from '../logic/scan.js';
import { emailReportTo } from '../handlers/reports.js';

type Ref = FirebaseFirestore.DocumentReference;

/** Thrown when an item has to wait for another one (a scan photo arriving before its scan). Retried. */
class TryAgain extends Error {}

const reject = (ref: Ref, reason: InboxRejectReason, flags: string[] = []) =>
  ref.update({ status: 'rejected', reason, flags, processedAt: FieldValue.serverTimestamp() });

export const processInbox = onDocumentCreated(
  {
    document: 'companies/{cid}/inbox/{id}',
    region: REGION,
    retry: true,
    secrets: ['SUN_META_KEY', 'SUN_FILE_KEY', 'SMTP_USER', 'SMTP_PASS'],
    memory: '512MiB',
    timeoutSeconds: 120
  },
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const ref = snap.ref;
    const item = snap.data() as InboxDoc;
    const { cid, id } = event.params as { cid: string; id: string };
    if (item.status !== 'pending') return; // retried after it was already handled

    // give up on retries older than a day so one broken item can't retry forever
    const ageMs = Date.now() - new Date(event.time).getTime();
    if (ageMs > 24 * 3600_000) return reject(ref, 'bad_payload', ['expired']);

    const parsed = zInboxItem.safeParse({ kind: item.kind, payload: item.payload });
    if (!parsed.success || parsed.data.payload.siteId !== item.siteId) return reject(ref, 'bad_payload');

    const userSnap = await db.doc(paths.user(cid, item.uid)).get();
    const user = userSnap.data() as UserDoc | undefined;
    if (!user || !user.active) return reject(ref, 'account_inactive');
    if (!user.siteIds.includes(item.siteId) && !['admin', 'manager'].includes(user.role)) return reject(ref, 'not_assigned');

    const siteSnap = await db.doc(paths.site(cid, item.siteId)).get();
    if (!siteSnap.exists) return reject(ref, 'not_assigned');
    const site = siteSnap.data() as SiteDoc;
    const ctx = { cid, id, ref, item, user: { ...user, id: item.uid }, site, createdAtMs: item.createdAt.toMillis() };

    try {
      switch (parsed.data.kind) {
        case 'scan':
          return await processScan(ctx, parsed.data.payload);
        case 'report':
          return await processReport(ctx, parsed.data.payload);
        case 'alert':
          return await processAlert(ctx, parsed.data.payload);
        case 'scanPhoto':
          return await processScanPhoto(ctx, parsed.data.payload);
      }
    } catch (e) {
      if (e instanceof TryAgain) throw e; // let Cloud Functions retry
      console.error('inbox item failed', { cid, id, kind: item.kind }, e);
      throw e;
    }
  }
);

interface Ctx {
  cid: string;
  id: string;
  ref: Ref;
  item: InboxDoc;
  user: UserDoc & { id: string };
  site: SiteDoc;
  createdAtMs: number;
}

/* ------------------------------------------------------------------- scans */
async function processScan(ctx: Ctx, p: ScanPayload) {
  const { cid, id, ref, user, site } = ctx;
  const sid = p.siteId;
  const cps = db.collection(paths.siteSub(cid, sid, 'checkpoints'));

  let tagUid = p.tagUid;
  let sun: { valid: boolean; counter: number } | undefined;
  if (p.sun) {
    const meta = parseKey(secretValue(SUN_META_KEY));
    const file = parseKey(secretValue(SUN_FILE_KEY));
    if (!meta || !file) return reject(ref, 'tag_signature', ['no_keys']);
    const r = verifySun(p.sun.picc, p.sun.cmac, meta, file);
    sun = { valid: r.valid, counter: r.counter };
    if (!r.valid) return reject(ref, 'tag_signature');
    tagUid = r.tagUid;
  }

  const cpQuery = await cps.where('tagUid', '==', tagUid).limit(1).get();
  const cpDoc = cpQuery.docs[0];
  const cp = cpDoc ? ({ id: cpDoc.id, ...(cpDoc.data() as CheckpointDoc) }) : null;

  // which patrol does this belong to: the one named, or the officer's open patrol that includes this checkpoint
  const runs = db.collection(paths.siteSub(cid, sid, 'tourRuns'));
  let runRef: Ref | null = p.runId ? runs.doc(p.runId) : null;
  if (!runRef && cp) {
    const open = await runs.where('officerId', '==', user.id).where('status', '==', 'in_progress').get();
    const match = open.docs.find((d) => (d.get('checkpointIds') as string[]).includes(cp.id));
    if (match) runRef = match.ref;
  }

  const scans = db.collection(paths.siteSub(cid, sid, 'scans'));
  const scanRef = scans.doc(id);

  await db.runTransaction(async (tx) => {
    const fresh = await tx.get(ref);
    if (fresh.get('status') !== 'pending') return;
    const cpSnap = cp ? await tx.get(cps.doc(cp.id)) : null;
    const cpNow = cpSnap?.exists ? ({ id: cpSnap.id, ...(cpSnap.data() as CheckpointDoc) }) : null;
    const runSnap = runRef ? await tx.get(runRef) : null;
    const run = runSnap?.exists ? (runSnap.data() as TourRunDoc) : null;
    const last = cpNow
      ? (await tx.get(scans.where('checkpointId', '==', cpNow.id).orderBy('serverAt', 'desc').limit(1))).docs[0]
      : undefined;

    const decision = decideScan({
      officerId: user.id,
      checkpoint: cpNow ? { id: cpNow.id, active: cpNow.active, tagType: cpNow.tagType, sunCounter: cpNow.sunCounter } : null,
      site: { geofence: site.geofence, requireGpsOnScan: !!site.requireGpsOnScan },
      gps: p.gps,
      sun,
      run: run ? { officerId: run.officerId, status: run.status, checkpointIds: run.checkpointIds, scannedIds: run.scannedIds, ordered: run.ordered } : p.runId ? { officerId: '', status: 'missing', checkpointIds: [], scannedIds: [], ordered: false } : null,
      deviceAtMs: p.deviceAt,
      serverNowMs: Date.now(),
      offline: p.offline,
      lastScan: last ? { id: last.id, officerId: String(last.get('officerId')), serverAtMs: (last.get('serverAt') as Timestamp).toMillis() } : null
    });

    if (!decision.ok) {
      tx.update(ref, { status: 'rejected', reason: decision.reason, processedAt: FieldValue.serverTimestamp() });
      return;
    }
    if (decision.duplicateOf) {
      tx.update(ref, { status: 'accepted', resultId: decision.duplicateOf, flags: decision.flags, processedAt: FieldValue.serverTimestamp() });
      return;
    }
    const now = FieldValue.serverTimestamp();
    tx.create(scanRef, {
      siteId: sid,
      ...(runRef && run ? { runId: runRef.id, tourId: run.tourId } : {}),
      checkpointId: cpNow!.id,
      checkpointName: cpNow!.name,
      officerId: user.id,
      officerName: user.name,
      deviceAt: Timestamp.fromMillis(p.deviceAt),
      serverAt: now,
      ...(p.gps ? { lat: p.gps.lat, lng: p.gps.lng, acc: p.gps.acc } : {}),
      ...(decision.onProperty !== undefined ? { onProperty: decision.onProperty } : {}),
      ...(p.note ? { note: p.note } : {}),
      verify: { method: sun ? 'sun' : 'uid', valid: true, ...(sun ? { counter: sun.counter } : {}) },
      lateSync: decision.flags.includes('late_sync'),
      clockSkew: decision.flags.includes('clock_skew'),
      clientId: id
    });
    tx.update(cps.doc(cpNow!.id), { lastScanAt: now, lastScanBy: user.name, ...(sun ? { sunCounter: sun.counter } : {}) });
    if (runRef && run && decision.run) {
      tx.update(runRef, {
        scannedIds: decision.run.scannedIds,
        scannedCount: decision.run.scannedIds.length,
        ...(decision.run.complete ? { status: 'completed', finishedAt: now, missed: [] } : {})
      });
    }
    tx.update(ref, { status: 'accepted', resultId: scanRef.id, flags: decision.flags, processedAt: now });
  });
}

/* ----------------------------------------------------------------- reports */
async function processReport(ctx: Ctx, p: ReportPayload) {
  const { cid, id, ref, user, site } = ctx;
  const vSnap = await db.doc(paths.reportTemplateVersion(cid, p.templateId, p.templateVersion)).get();
  if (!vSnap.exists) return reject(ref, 'template_changed');
  const t = vSnap.data() as TemplateVersionDoc;
  if (t.siteId && t.siteId !== p.siteId) return reject(ref, 'bad_payload');
  if (t.managersOnly && user.role === 'officer') return reject(ref, 'not_allowed');

  const checked = buildReportValuesSchema(t.fields).safeParse(p.values);
  if (!checked.success) return reject(ref, 'bad_payload', [checked.error.issues[0]?.message ?? 'invalid']);
  const values = checked.data as Record<string, unknown>;
  const photoPaths = photoPathsIn(t.fields, values);
  const prefix = `companies/${cid}/sites/${p.siteId}/reports/${id}/`;
  if (photoPaths.some((x) => !x.startsWith(prefix))) return reject(ref, 'bad_payload', ['photo_path']);
  // photos upload separately (they may arrive after the report when signal is weak): wait for them
  const exists = await Promise.all(photoPaths.map((x) => bucket().file(x).exists().then(([e]) => e)));
  let missingPhotos: string[] = [];
  if (exists.some((e) => !e)) {
    if (Date.now() - ctx.createdAtMs > 6 * 3600_000) {
      // waited 6 hours: file the report anyway and note which photos never arrived
      missingPhotos = photoPaths.filter((_, i) => !exists[i]);
    } else {
      throw new TryAgain('waiting for photos');
    }
  }

  const reportRef = db.doc(paths.siteDoc(cid, p.siteId, 'reports', id));
  const created = await db.runTransaction(async (tx) => {
    const fresh = await tx.get(ref);
    if (fresh.get('status') !== 'pending') return false;
    tx.create(reportRef, {
      siteId: p.siteId,
      templateId: p.templateId,
      templateVersion: p.templateVersion,
      templateSnapshot: { name: t.name, type: t.type, fields: t.fields },
      type: t.type,
      title: p.title,
      priority: p.priority,
      values,
      photoPaths: photoPaths.filter((x) => !missingPhotos.includes(x)),
      ...(missingPhotos.length ? { missingPhotos } : {}),
      officerId: user.id,
      officerName: user.name,
      status: 'submitted',
      clientVisible: t.clientVisibleByDefault,
      deviceAt: Timestamp.fromMillis(p.deviceAt),
      serverAt: FieldValue.serverTimestamp(),
      ...(p.gps ? { lat: p.gps.lat, lng: p.gps.lng } : {}),
      clientId: id
    });
    tx.update(ref, { status: 'accepted', resultId: id, processedAt: FieldValue.serverTimestamp() });
    return true;
  });
  if (!created) return;

  const urgent = p.priority === 'High' || p.priority === 'Critical';
  const isIncident = /incident/i.test(t.type);
  const shouldEmail = t.emailOnSubmit || site.email?.allReports || (site.email?.incidents !== false && (isIncident || urgent));
  if (shouldEmail && t.clientVisibleByDefault) {
    const report = (await reportRef.get()).data() as Parameters<typeof emailReportTo>[3];
    await emailReportTo(cid, p.siteId, id, report).catch((e) => console.error('report email failed', e));
  }
  if (urgent) {
    const mgrs = await managersOf(cid, p.siteId);
    await pushTo(cid, mgrs, {
      title: `${p.priority} report · ${site.name}`,
      body: `${user.name}: ${p.title}`,
      data: { type: 'report', siteId: p.siteId, reportId: id }
    }).catch((e) => console.error('push failed', e));
  }
}

/* ------------------------------------------------------------------ alerts */
async function processAlert(ctx: Ctx, p: AlertPayload) {
  const { cid, id, ref, user, site } = ctx;
  const alertRef = db.doc(paths.siteDoc(cid, p.siteId, 'alerts', id));
  const created = await db.runTransaction(async (tx) => {
    const fresh = await tx.get(ref);
    if (fresh.get('status') !== 'pending') return false;
    tx.create(alertRef, {
      siteId: p.siteId,
      kind: p.kind,
      status: 'open',
      officerId: user.id,
      officerName: user.name,
      deviceAt: Timestamp.fromMillis(p.deviceAt),
      serverAt: FieldValue.serverTimestamp(),
      ...(p.gps ? { lat: p.gps.lat, lng: p.gps.lng, acc: p.gps.acc } : {}),
      ...(p.note ? { note: p.note } : {})
    });
    tx.update(ref, { status: 'accepted', resultId: id, processedAt: FieldValue.serverTimestamp() });
    return true;
  });
  if (!created) return;

  const mgrs = await managersOf(cid, p.siteId);
  const what = p.kind === 'panic' ? 'PANIC' : 'Watch Mode: no check-in';
  const where = p.gps ? ` https://maps.google.com/?q=${p.gps.lat},${p.gps.lng}` : '';
  const notified = await pushTo(cid, mgrs, {
    title: `🚨 ${what} · ${site.name}`,
    body: `${user.name} needs help.${where}`,
    data: { type: 'alert', siteId: p.siteId, alertId: id },
    urgent: true
  }).catch((e) => {
    console.error('panic push failed', e);
    return [] as string[];
  });
  await alertRef.update({ notified: notified.map((uid) => ({ uid, via: 'push' })) });
}

/* ------------------------------------------------------------- scan photos */
async function processScanPhoto(ctx: Ctx, p: { siteId: string; scanClientId: string; photoPath: string }) {
  const { cid, ref } = ctx;
  const prefix = storagePaths.scanPhoto(cid, p.siteId, p.scanClientId, 'x').slice(0, -1);
  if (!p.photoPath.startsWith(prefix)) return reject(ref, 'bad_payload', ['photo_path']);
  const [exists] = await bucket().file(p.photoPath).exists();
  if (!exists) return reject(ref, 'photo_missing');

  const scanItem = await db.doc(paths.inboxItem(cid, p.scanClientId)).get();
  if (!scanItem.exists || scanItem.get('uid') !== ctx.item.uid) return reject(ref, 'bad_payload', ['no_scan']);
  const status = scanItem.get('status');
  if (status === 'pending') throw new TryAgain('scan not processed yet');
  if (status === 'rejected') return reject(ref, 'bad_payload', ['scan_rejected']);

  const scanId = String(scanItem.get('resultId'));
  await db.doc(paths.siteDoc(cid, p.siteId, 'scans', scanId)).update({ photoPath: p.photoPath });
  await ref.update({ status: 'accepted', resultId: scanId, processedAt: FieldValue.serverTimestamp() });
}
