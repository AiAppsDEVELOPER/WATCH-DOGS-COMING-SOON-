// Moves Watch Dogs v1 data (top-level collections in the same Firebase project) into the v2 layout
// under companies/{COMPANY_ID}/. It only reads v1 data — nothing in v1 is changed or deleted, so the
// old app keeps working until you switch over.
//
// DRY_RUN=true (the default) only counts what it would move. Set DRY_RUN=false to write.
// Officers keep their existing Employee ID + PIN: the first time each signs in to v2, the PIN is checked
// against their old login once and stored as a hash (needs LEGACY_WEB_API_KEY set on the functions).
import { buildClaims, normalizeTagUid, paths, STARTER_TEMPLATES, type Role, type TemplateField } from '@awd/shared';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp, type DocumentData, type WriteBatch } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

const CID = process.env.COMPANY_ID?.trim() || 'apex';
const DRY = process.env.DRY_RUN !== 'false';
const BUCKET = process.env.STORAGE_BUCKET?.trim();

initializeApp({ projectId: process.env.FIREBASE_PROJECT_ID || process.env.GCLOUD_PROJECT, ...(BUCKET ? { storageBucket: BUCKET } : {}) });
const db = getFirestore();
db.settings({ ignoreUndefinedProperties: true });
const auth = getAuth();
const bucket = () => getStorage().bucket();

const counts: Record<string, number> = {};
const warn: string[] = [];
const bump = (k: string) => (counts[k] = (counts[k] ?? 0) + 1);

/* --------------------------------------------------------------- helpers */
function ts(v: unknown, fallback?: Timestamp): Timestamp | undefined {
  if (v instanceof Timestamp) return v;
  if (typeof v === 'string' && v) {
    const t = Date.parse(v);
    if (!Number.isNaN(t)) return Timestamp.fromMillis(t);
  }
  if (typeof v === 'number') return Timestamp.fromMillis(v);
  if (v && typeof v === 'object' && 'seconds' in (v as Record<string, unknown>)) return new Timestamp(Number((v as { seconds: number }).seconds), 0);
  return fallback;
}
const NOW = Timestamp.now();

class Writer {
  private batch: WriteBatch = db.batch();
  private n = 0;
  async set(path: string, data: DocumentData) {
    bump(path.split('/').slice(-2, -1)[0]!);
    if (DRY) return;
    this.batch.set(db.doc(path), data, { merge: true });
    if (++this.n >= 400) await this.flush();
  }
  async flush() {
    if (DRY || !this.n) return;
    await this.batch.commit();
    this.batch = db.batch();
    this.n = 0;
  }
}
const w = new Writer();

async function all(col: string) {
  return (await db.collection(col).get()).docs;
}

/** Moves a v1 photo (data: URL or Storage download URL) to the v2 path. Returns the new path, or null. */
async function movePhoto(src: unknown, dest: string): Promise<string | null> {
  if (typeof src !== 'string' || !src) return null;
  if (DRY) return dest;
  try {
    if (src.startsWith('data:')) {
      const m = /^data:([^;]+);base64,(.*)$/.exec(src);
      if (!m) return null;
      await bucket().file(dest).save(Buffer.from(m[2]!, 'base64'), { contentType: m[1], resumable: false, metadata: { metadata: { uploadedBy: 'migration' } } });
      return dest;
    }
    const m = /\/o\/([^?]+)/.exec(src);
    if (m) {
      await bucket().file(decodeURIComponent(m[1]!)).copy(bucket().file(dest));
      return dest;
    }
  } catch (e) {
    warn.push(`photo not moved (${dest}): ${(e as Error).message}`);
  }
  return null;
}

/* ------------------------------------------------------------- migration */
async function main() {
  console.log(`${DRY ? 'DRY RUN — nothing will be written' : 'WRITING'} · v1 → companies/${CID}/`);
  if (!(await db.doc(paths.company(CID)).get()).exists) throw new Error(`Run the Setup workflow first (companies/${CID} doesn't exist).`);

  // properties
  const siteIds = new Set<string>();
  for (const d of await all('sites')) {
    const s = d.data();
    siteIds.add(d.id);
    const b = s.boundary as { type?: string; lat?: number; lng?: number; radius?: number; corners?: { lat: number; lng: number }[] } | null;
    const geofence =
      b?.type === 'circle' && b.lat != null && b.lng != null
        ? { type: 'circle', lat: b.lat, lng: b.lng, radiusM: Math.max(25, Math.round(b.radius ?? 200)) }
        : b?.type === 'polygon' && b.corners?.length
          ? { type: 'polygon', points: b.corners }
          : undefined;
    await w.set(paths.site(CID, d.id), {
      name: s.name ?? d.id,
      address: s.address ?? '',
      timeZone: 'America/New_York',
      ...(geofence ? { geofence } : {}),
      shiftPattern: ['3x8', '2x12', '1x24'].includes(s.shiftPattern) ? s.shiftPattern : '3x8',
      shiftStartHour: Number.isInteger(s.shiftStart) ? s.shiftStart : 7,
      tracking: { on: !!s.trackingOn, everyMin: s.trackEveryMin ?? 2, offAlertMin: s.offAlertMin ?? 5 },
      passdownItems: Array.isArray(s.passdownItems) ? s.passdownItems : [],
      email: {
        to: [...(s.emailTo ?? [])],
        includeClients: s.emailClientUsers !== false,
        incidents: s.emailIncidents !== false,
        allReports: !!s.emailAllReports,
        shiftSummary: s.emailShiftSummary !== false,
        missedTours: false
      },
      requireGpsOnScan: false,
      active: s.active !== false,
      createdAt: ts(s.createdAt, NOW),
      updatedAt: NOW
    });
  }

  // people
  const pinByEmp = new Map<string, { uid: string; ver: number }>();
  const users = await all('users');
  for (const d of users) {
    const u = d.data();
    if (String(u.email ?? '').startsWith('emailrobot@')) continue; // the old Email Robot isn't needed in v2
    const role: Role = (['admin', 'manager', 'supervisor', 'officer', 'client'] as const).includes(u.role) ? u.role : 'officer';
    let sites = (u.siteIds ?? []).filter((s: string) => siteIds.has(s));
    if (role === 'officer' && sites.length > 1) {
      warn.push(`${u.name}: officer had ${sites.length} posts; kept the first (${sites[0]})`);
      sites = sites.slice(0, 1);
    }
    const replaced = !!u.replacedBy;
    const active = u.active !== false && !replaced;
    const isPin = u.loginType === 'pin';
    await w.set(paths.user(CID, d.id), {
      name: u.name ?? 'Unnamed',
      role,
      siteIds: sites,
      active,
      loginType: isPin ? 'pin' : 'email',
      ...(isPin && u.employeeId ? { employeeId: String(u.employeeId).toUpperCase() } : {}),
      ...(!isPin && u.email ? { email: String(u.email).toLowerCase() } : {}),
      ...(u.phone ? { phone: String(u.phone) } : {}),
      cv: 1,
      createdAt: ts(u.createdAt, NOW),
      updatedAt: NOW,
      migratedFromV1: true
    });
    if (isPin && u.employeeId && active) {
      const emp = String(u.employeeId).toUpperCase();
      const ver = Number(u.pinVersion ?? 1);
      if ((pinByEmp.get(emp)?.ver ?? 0) < ver) pinByEmp.set(emp, { uid: d.id, ver });
      if (!DRY) await db.doc(paths.pinCredential(CID, d.id)).set({ legacyEmail: u.email, failedCount: 0 }, { merge: true });
    }
    if (!active && !DRY) await db.doc(paths.disabled(CID, d.id)).set({ at: NOW, reason: replaced ? 'old PIN login (replaced in v1)' : 'inactive in v1', by: 'migration' });
    if (!DRY) {
      try {
        if (active) await auth.setCustomUserClaims(d.id, { ...buildClaims({ cid: CID, role, siteIds: sites, cv: 1 }) });
      } catch (e) {
        warn.push(`${u.name}: sign-in permissions not set (${(e as Error).message})`);
      }
    }
  }
  for (const [emp, { uid }] of pinByEmp) if (!DRY) await db.doc(paths.employeeIndex(CID, emp)).set({ uid });
  console.log(`  ${pinByEmp.size} officers keep their Employee ID + PIN`);

  // team lists per property
  if (!DRY) {
    for (const sid of siteIds) {
      const team = users
        .map((d) => ({ id: d.id, ...d.data() }) as DocumentData & { id: string })
        .filter((u) => u.active !== false && !u.replacedBy && (u.siteIds ?? []).includes(sid) && u.role !== 'client' && !String(u.email ?? '').startsWith('emailrobot@'))
        .map((u) => ({ uid: u.id, name: u.name, role: u.role, ...(u.phone ? { phone: u.phone } : {}) }));
      await db.doc(paths.site(CID, sid)).set({ team }, { merge: true });
    }
  }

  // checkpoints and tours
  for (const d of await all('checkpoints')) {
    const c = d.data();
    if (!siteIds.has(c.siteId)) continue;
    const tag = normalizeTagUid(c.tagId ?? '');
    await w.set(paths.siteDoc(CID, c.siteId, 'checkpoints', d.id), {
      siteId: c.siteId,
      name: c.name ?? 'Checkpoint',
      tagType: 'uid',
      ...(tag ? { tagUid: tag } : {}),
      instructions: c.instructions ?? '',
      requirePhoto: !!c.requirePhoto,
      active: c.active !== false,
      createdAt: ts(c.createdAt, NOW),
      updatedAt: NOW
    });
    if (!tag) warn.push(`checkpoint "${c.name}" has no tag registered`);
  }
  const tourCps = new Map<string, string[]>();
  for (const d of await all('tours')) {
    const t = d.data();
    if (!siteIds.has(t.siteId)) continue;
    tourCps.set(d.id, t.checkpointIds ?? []);
    await w.set(paths.siteDoc(CID, t.siteId, 'tours', d.id), {
      siteId: t.siteId,
      name: t.name ?? 'Tour',
      checkpointIds: t.checkpointIds ?? [],
      ordered: !!t.enforceOrder,
      everyMin: Math.round(Number(t.everyHours ?? 0) * 60),
      allowedMin: 60,
      windows: [],
      active: t.active !== false,
      createdAt: ts(t.createdAt, NOW),
      updatedAt: NOW
    });
  }

  // patrols and scans
  for (const d of await all('tourRuns')) {
    const r = d.data();
    if (!siteIds.has(r.siteId)) continue;
    const started = ts(r.startedAt, NOW)!;
    const status = ['in_progress', 'completed', 'incomplete', 'missed', 'cancelled'].includes(r.status) ? r.status : 'incomplete';
    await w.set(paths.siteDoc(CID, r.siteId, 'tourRuns', d.id), {
      siteId: r.siteId,
      tourId: r.tourId ?? '',
      tourName: r.tourName ?? 'Tour',
      officerId: r.officerId ?? '',
      officerName: r.officerName ?? '',
      status: status === 'in_progress' ? 'incomplete' : status, // v1 patrols left open are closed
      checkpointIds: r.checkpointIds ?? tourCps.get(r.tourId) ?? [],
      scannedIds: r.scannedIds ?? [],
      missed: r.missed ?? [],
      ordered: !!r.enforceOrder,
      total: r.total ?? (r.checkpointIds ?? []).length,
      scannedCount: r.scannedCount ?? (r.scannedIds ?? []).length,
      startedAt: started,
      dueAt: Timestamp.fromMillis(started.toMillis() + 3600_000),
      finishedAt: ts(r.finishedAt, ts(r.lastScanAt, started)),
      migratedFromV1: true
    });
  }
  for (const d of await all('scans')) {
    const s = d.data();
    if (!siteIds.has(s.siteId)) continue;
    const at = ts(s.at, NOW)!;
    await w.set(paths.siteDoc(CID, s.siteId, 'scans', d.id), {
      siteId: s.siteId,
      ...(s.runId ? { runId: s.runId } : {}),
      ...(s.tourId ? { tourId: s.tourId } : {}),
      checkpointId: s.checkpointId ?? '',
      checkpointName: s.checkpointName ?? '',
      officerId: s.officerId ?? '',
      officerName: s.officerName ?? '',
      deviceAt: at,
      serverAt: ts(s.serverAt, at),
      ...(s.lat != null ? { lat: s.lat, lng: s.lng, acc: s.acc ?? 0 } : {}),
      verify: { method: 'uid', valid: true },
      lateSync: false,
      clockSkew: false,
      clientId: d.id,
      migratedFromV1: true
    });
  }

  // reports (with photos moved to Storage)
  const v1Templates = new Map<string, { fields: TemplateField[] }>();
  for (const d of await all('reportTemplates')) v1Templates.set(d.id, { fields: d.get('fields') ?? [] });
  for (const t of STARTER_TEMPLATES) v1Templates.set(t.key, { fields: t.fields });

  for (const d of await all('reports')) {
    const r = d.data();
    if (!siteIds.has(r.siteId)) continue;
    let fields: TemplateField[];
    let values: Record<string, unknown>;
    if (r.values && typeof r.values === 'object') {
      const known = (r.fields as TemplateField[] | undefined) ?? v1Templates.get(r.templateId)?.fields ?? [];
      fields = known.map((f) => ({ ...f, required: false }));
      for (const k of Object.keys(r.values)) if (!fields.some((f) => f.id === k)) fields.push({ id: k, type: 'text', label: k, required: false });
      values = {};
      for (const f of fields) {
        const v = (r.values as Record<string, unknown>)[f.id];
        if (f.type === 'livephoto' || f.type === 'galleryphoto') {
          const list: string[] = [];
          for (const [i, src] of (Array.isArray(v) ? v : []).entries()) {
            const p = await movePhoto(src, `companies/${CID}/sites/${r.siteId}/reports/${d.id}/${f.id}_${i}.jpg`);
            if (p) list.push(p);
          }
          if (list.length) values[f.id] = list;
        } else if (f.type === 'signature') {
          const p = await movePhoto(v, `companies/${CID}/sites/${r.siteId}/reports/${d.id}/${f.id}_signature.jpg`);
          if (p) values[f.id] = p;
        } else if (v !== '' && v != null) {
          values[f.id] = f.type === 'datetime' && typeof v === 'string' ? Date.parse(v) || v : v;
        }
      }
    } else {
      // oldest v1 reports: title + body (+ photos)
      fields = [
        { id: 'narrative', type: 'textarea', label: 'Report', required: false },
        { id: 'category', type: 'text', label: 'Category', required: false },
        { id: 'policeCalled', type: 'text', label: 'Police called', required: false },
        { id: 'caseNumber', type: 'text', label: 'Case #', required: false },
        { id: 'persons', type: 'textarea', label: 'Persons involved', required: false },
        { id: 'photos', type: 'livephoto', label: 'Photos', required: false, maxPhotos: 10 }
      ];
      values = Object.fromEntries(
        [['narrative', r.body], ['category', r.category], ['policeCalled', r.policeCalled], ['caseNumber', r.caseNumber], ['persons', r.persons]].filter(([, v]) => v)
      );
      const list: string[] = [];
      for (const [i, src] of ((r.photos as unknown[]) ?? []).entries()) {
        const p = await movePhoto(src, `companies/${CID}/sites/${r.siteId}/reports/${d.id}/photo_${i}.jpg`);
        if (p) list.push(p);
      }
      if (list.length) values.photos = list;
    }
    const photoPaths = Object.values(values).flatMap((v) => (Array.isArray(v) ? v : typeof v === 'string' && v.startsWith('companies/') ? [v] : [])) as string[];
    const at = ts(r.createdAt, NOW)!;
    const prio = ['Low', 'Normal', 'High', 'Critical'].includes(r.priority) ? r.priority : r.incident ? 'High' : 'Normal';
    await w.set(paths.siteDoc(CID, r.siteId, 'reports', d.id), {
      siteId: r.siteId,
      templateId: r.templateId ?? 'v1',
      templateVersion: 1,
      templateSnapshot: { name: r.type ?? 'Report', type: r.type ?? 'Report', fields },
      type: r.type ?? 'Report',
      title: r.title ?? r.type ?? 'Report',
      priority: prio,
      values,
      photoPaths,
      officerId: r.officerId ?? '',
      officerName: r.officerName ?? '',
      status: r.reviewed ? 'reviewed' : 'submitted',
      clientVisible: r.clientVisible !== false,
      deviceAt: at,
      serverAt: ts(r.serverAt, at),
      ...(r.lat != null ? { lat: r.lat, lng: r.lng } : {}),
      clientId: d.id,
      migratedFromV1: true
    });
  }

  // message board, post orders, contacts
  for (const d of await all('messages')) {
    const m = d.data();
    if (!siteIds.has(m.siteId)) continue;
    const at = ts(m.createdAt, NOW);
    await w.set(paths.siteDoc(CID, m.siteId, 'messages', d.id), {
      siteId: m.siteId, title: m.title ?? '', body: m.body ?? '', priority: ['Normal', 'Important', 'Urgent'].includes(m.priority) ? m.priority : 'Normal',
      requireRead: false, pinned: false, fromId: m.fromId ?? '', fromName: m.fromName ?? '', createdAt: at, updatedAt: at
    });
    for (const [uid, when] of Object.entries((m.readBy ?? {}) as Record<string, unknown>)) {
      await w.set(`${paths.siteDoc(CID, m.siteId, 'messages', d.id)}/reads/${uid}`, { at: ts(when, NOW), name: users.find((u) => u.id === uid)?.get('name') ?? '' });
    }
  }
  let order = 0;
  for (const d of await all('postOrders')) {
    const o = d.data();
    if (!siteIds.has(o.siteId)) continue;
    await w.set(paths.siteDoc(CID, o.siteId, 'postOrders', d.id), {
      siteId: o.siteId, title: o.title ?? '', body: o.body ?? '', category: ['Post Orders', 'Escalation', 'Procedure', 'Site Info'].includes(o.category) ? o.category : 'Post Orders',
      order: order++, version: 1, updatedAt: ts(o.updatedAt, NOW), updatedBy: 'migration'
    });
    for (const [uid, when] of Object.entries((o.acks ?? {}) as Record<string, unknown>)) {
      await w.set(`${paths.siteDoc(CID, o.siteId, 'postOrders', d.id)}/acks/${uid}`, { version: 1, at: ts(when, NOW), name: users.find((u) => u.id === uid)?.get('name') ?? '' });
    }
  }
  for (const d of await all('contacts')) {
    const c = d.data();
    if (!siteIds.has(c.siteId)) continue;
    const phone = String(c.phone ?? '').replace(/[^\d+]/g, '');
    if (phone.length < 7) continue;
    await w.set(paths.siteDoc(CID, c.siteId, 'contacts', d.id), { siteId: c.siteId, name: c.name ?? '', phone, note: c.note ?? '', order: c.order ?? 0 });
  }

  // pass-downs, alerts, shift summaries
  for (const d of await all('passdowns')) {
    const p = d.data();
    if (!siteIds.has(p.siteId)) continue;
    await w.set(paths.siteDoc(CID, p.siteId, 'passdowns', d.id), { ...p, at: ts(p.at, NOW), ...(p.confirmedAt ? { confirmedAt: ts(p.confirmedAt) } : {}) });
  }
  for (const d of await all('alerts')) {
    const a = d.data();
    if (!siteIds.has(a.siteId)) continue;
    const reason = String(a.reason ?? a.type ?? '').toLowerCase();
    const kind = reason.includes('watch') ? 'watch_mode' : reason.includes('off') || reason.includes('property') ? 'off_property' : a.level === 'info' ? 'missed_tour' : 'panic';
    const at = ts(a.at, NOW);
    await w.set(paths.siteDoc(CID, a.siteId, 'alerts', d.id), {
      siteId: a.siteId, kind, status: a.status === 'open' ? 'resolved' : ['acknowledged', 'resolved', 'cancelled'].includes(a.status) ? a.status : 'resolved',
      officerId: a.officerId ?? '', officerName: a.officerName ?? '', deviceAt: at, serverAt: ts(a.serverAt, at),
      ...(a.lat != null ? { lat: a.lat, lng: a.lng } : {}), note: a.reason ?? a.message ?? '', resolveNote: 'Closed during the move to v2'
    });
  }
  for (const d of await all('shiftSummaries')) {
    const s = d.data();
    if (!siteIds.has(s.siteId)) continue;
    await w.set(paths.siteDoc(CID, s.siteId, 'shiftSummaries', d.id), { ...s, migratedFromV1: true });
  }

  await w.flush();
  if (!DRY) await db.doc(paths.company(CID)).set({ migratedFromV1At: FieldValue.serverTimestamp() }, { merge: true });

  console.log('\nCounts:');
  for (const [k, v] of Object.entries(counts).sort()) console.log(`  ${k.padEnd(16)} ${v}`);
  if (warn.length) {
    console.log(`\nNotes (${warn.length}):`);
    warn.slice(0, 100).forEach((x) => console.log('  - ' + x));
  }
  console.log(DRY ? '\nDry run only. Run again with DRY_RUN=false to move the data.' : '\n✔ Move finished. v1 data was not changed.');
}

main().catch((e) => {
  console.error('✘ Migration failed:', e.message ?? e);
  process.exit(1);
});
