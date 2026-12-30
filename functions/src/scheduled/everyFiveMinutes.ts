// Runs every 5 minutes: closes overdue patrols, flags missed tours, writes and emails shift summaries.
import { paths, shiftWindowAt, type SiteDoc, type TourDoc, type TourRunDoc } from '@awd/shared';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { db, FieldValue, REGION, Timestamp } from '../lib/admin.js';
import { esc, fmtTime, row, shell, table } from '../lib/format.js';
import { queueMail, siteRecipients } from '../lib/mail.js';
import { managersOf, pushTo } from '../lib/push.js';
import { finishOutcome } from '../logic/run.js';
import { slotCovered, slotJustEnded } from '../logic/tourDue.js';

export const everyFiveMinutes = onSchedule(
  { schedule: 'every 5 minutes', region: REGION, timeoutSeconds: 300, memory: '512MiB', secrets: ['SMTP_USER', 'SMTP_PASS'] },
  async () => {
    const companies = await db.collection('companies').where('active', '==', true).get();
    for (const company of companies.docs) {
      const sites = await db.collection(paths.sites(company.id)).where('active', '==', true).get();
      for (const s of sites.docs) {
        const site = s.data() as SiteDoc;
        const jobs = [closeOverdueRuns, flagMissedTours, writeShiftSummary];
        for (const job of jobs) {
          try {
            await job(company.id, s.id, site);
          } catch (e) {
            console.error(`${job.name} failed`, { cid: company.id, sid: s.id }, e);
          }
        }
      }
    }
  }
);

async function alertManagers(cid: string, sid: string, site: SiteDoc, id: string, data: Record<string, unknown>, push: { title: string; body: string }) {
  const ref = db.doc(paths.siteDoc(cid, sid, 'alerts', id));
  try {
    await ref.create({ siteId: sid, status: 'open', serverAt: FieldValue.serverTimestamp(), deviceAt: FieldValue.serverTimestamp(), ...data });
  } catch {
    return; // already raised
  }
  const mgrs = await managersOf(cid, sid);
  await pushTo(cid, mgrs, { ...push, data: { type: 'alert', siteId: sid, alertId: id } }).catch(() => {});
}

/** Patrols past their time limit are closed as incomplete. */
export async function closeOverdueRuns(cid: string, sid: string, site: SiteDoc) {
  const overdue = await db
    .collection(paths.siteSub(cid, sid, 'tourRuns'))
    .where('status', '==', 'in_progress')
    .where('dueAt', '<', Timestamp.now())
    .limit(50)
    .get();
  for (const d of overdue.docs) {
    const run = d.data() as TourRunDoc;
    const out = finishOutcome(run);
    const names = await Promise.all(
      out.missed.map(async (id) => String((await db.doc(paths.siteDoc(cid, sid, 'checkpoints', id)).get()).get('name') ?? id))
    );
    await d.ref.update({ status: out.status, missed: names, finishedAt: run.dueAt, closedBy: 'system' });
    if (out.status === 'incomplete') {
      await alertManagers(
        cid, sid, site, `late_${d.id}`,
        { kind: 'missed_tour', officerId: run.officerId, officerName: run.officerName, runId: d.id, tourName: run.tourName, note: `Patrol not finished in time. Missed: ${names.join(', ')}` },
        { title: `Patrol not finished · ${site.name}`, body: `${run.officerName} — ${run.tourName}: ${names.length} checkpoint(s) missed` }
      );
    }
  }
}

/** A tour that should run every N minutes but nobody started it in the last slot. */
export async function flagMissedTours(cid: string, sid: string, site: SiteDoc) {
  const tours = await db.collection(paths.siteSub(cid, sid, 'tours')).where('active', '==', true).get();
  const tz = site.timeZone ?? 'America/New_York';
  for (const t of tours.docs) {
    const tour = t.data() as TourDoc;
    const slot = slotJustEnded(Date.now(), tz, tour);
    if (!slot) continue;
    const runs = await db
      .collection(paths.siteSub(cid, sid, 'tourRuns'))
      .where('tourId', '==', t.id)
      .where('startedAt', '>=', Timestamp.fromMillis(slot.startMs))
      .where('startedAt', '<', Timestamp.fromMillis(slot.endMs))
      .get();
    const starts = runs.docs.filter((r) => r.get('status') !== 'cancelled').map((r) => (r.get('startedAt') as Timestamp).toMillis());
    if (slotCovered(slot, starts)) continue;
    await alertManagers(
      cid, sid, site, `missed_${t.id}_${slot.id}`,
      { kind: 'missed_tour', officerId: '', officerName: '', tourName: tour.name, note: `No patrol started between ${fmtTime(slot.startMs, tz)} and ${fmtTime(slot.endMs, tz)}` },
      { title: `Missed tour · ${site.name}`, body: `${tour.name} was not started in the last ${tour.everyMin} minutes.` }
    );
  }
}

/** When a shift ends: one summary document, emailed to the property manager if turned on. */
export async function writeShiftSummary(cid: string, sid: string, site: SiteDoc) {
  const tz = site.timeZone ?? 'America/New_York';
  const current = shiftWindowAt(Date.now(), site.shiftPattern ?? '3x8', site.shiftStartHour ?? 7, tz);
  const prev = shiftWindowAt(current.startMs - 1, site.shiftPattern ?? '3x8', site.shiftStartHour ?? 7, tz);
  const ref = db.doc(paths.siteDoc(cid, sid, 'shiftSummaries', prev.id));
  if ((await ref.get()).exists) return;

  const from = Timestamp.fromMillis(prev.startMs);
  const to = Timestamp.fromMillis(prev.endMs);
  const sub = (c: 'tourRuns' | 'scans' | 'reports' | 'alerts', field: string) =>
    db.collection(paths.siteSub(cid, sid, c)).where(field, '>=', from).where(field, '<', to).get();
  const [runs, scans, reports, alerts, cps] = await Promise.all([
    sub('tourRuns', 'startedAt'),
    sub('scans', 'serverAt'),
    sub('reports', 'serverAt'),
    sub('alerts', 'serverAt'),
    db.collection(paths.siteSub(cid, sid, 'checkpoints')).where('active', '==', true).get()
  ]);

  const officers = new Set<string>();
  scans.forEach((d) => officers.add(String(d.get('officerName'))));
  reports.forEach((d) => officers.add(String(d.get('officerName'))));
  runs.forEach((d) => officers.add(String(d.get('officerName'))));
  const runCount = (st: string) => runs.docs.filter((d) => d.get('status') === st).length;
  const scannedCp = new Set(scans.docs.map((d) => String(d.get('checkpointId'))));
  const notScanned = cps.docs.filter((d) => !scannedCp.has(d.id)).map((d) => String(d.get('name')));
  const summary = {
    siteId: sid,
    shiftId: prev.id,
    startAt: from,
    endAt: to,
    officers: [...officers].filter(Boolean).sort(),
    patrols: { total: runs.size, completed: runCount('completed'), incomplete: runCount('incomplete'), cancelled: runCount('cancelled') },
    scans: scans.size,
    checkpointsNotScanned: notScanned,
    reports: reports.docs.map((d) => ({ id: d.id, title: String(d.get('title')), type: String(d.get('type')), priority: String(d.get('priority')), clientVisible: !!d.get('clientVisible') })),
    alerts: alerts.docs.map((d) => ({ id: d.id, kind: String(d.get('kind')), status: String(d.get('status')), officerName: String(d.get('officerName') ?? '') })),
    createdAt: FieldValue.serverTimestamp()
  };
  try {
    await ref.create(summary);
  } catch {
    return; // another run wrote it
  }

  if (site.email?.shiftSummary === false) return;
  const visibleReports = summary.reports.filter((r) => r.clientVisible);
  const body =
    table(
      row('Shift', `${fmtTime(prev.startMs, tz)} – ${fmtTime(prev.endMs, tz)}`) +
        row('Officers', summary.officers.join(', ') || '—') +
        row('Patrols', `${summary.patrols.completed} completed, ${summary.patrols.incomplete} incomplete of ${summary.patrols.total}`) +
        row('Checkpoint scans', String(summary.scans)) +
        row('Checkpoints not scanned', notScanned.join(', ') || 'None') +
        row('Reports', visibleReports.length ? visibleReports.map((r) => `${r.type}: ${r.title} (${r.priority})`).join('\n') : 'None')
    ) + `<p style="color:#6b7280;font-size:12px;margin-top:12px">Full details are in your client portal.</p>`;
  await queueMail({
    cid,
    to: await siteRecipients(cid, sid, site),
    subject: `[${site.name}] Shift summary · ${fmtTime(prev.startMs, tz)}`,
    html: shell(`Shift summary · ${esc(site.name)}`, body)
  });
}
