// Report review: amend (with revision history), client visibility, email, PDF; template publishing.
import {
  buildReportValuesSchema,
  paths,
  photoPathsIn,
  storagePaths,
  type CompanyDoc,
  type ReportDoc,
  type SiteDoc,
  type TemplateDoc
} from '@awd/shared';
import { bucket, db, FieldValue } from '../lib/admin.js';
import { isCompanyWide, requireActiveCaller, requireManages, requireRole } from '../lib/access.js';
import { audit } from '../lib/audit.js';
import { callable } from '../lib/callable.js';
import { fail } from '../lib/errors.js';
import { esc, fmtTime, row, shell, table, valueText } from '../lib/format.js';
import { queueMail, siteRecipients } from '../lib/mail.js';
import { buildReportPdf } from '../lib/pdf.js';

async function loadReport(cid: string, siteId: string, reportId: string) {
  const ref = db.doc(paths.siteDoc(cid, siteId, 'reports', reportId));
  const snap = await ref.get();
  if (!snap.exists) fail('input/invalid', 'Report not found.');
  return { ref, report: snap.data() as ReportDoc };
}

export async function loadImage(path: string): Promise<Buffer | null> {
  try {
    const [buf] = await bucket().file(path).download();
    return buf;
  } catch {
    return null;
  }
}

/** Builds the report PDF, saves it to Storage (exports/), and returns its bytes. */
export async function renderReportPdf(cid: string, siteId: string, reportId: string, report: ReportDoc) {
  const [company, site] = await Promise.all([db.doc(paths.company(cid)).get(), db.doc(paths.site(cid, siteId)).get()]);
  const s = site.data() as SiteDoc;
  const buf = await buildReportPdf({
    companyName: (company.data() as CompanyDoc | undefined)?.name ?? 'Apex Secured Solutions',
    siteName: s?.name ?? siteId,
    timeZone: s?.timeZone ?? 'America/New_York',
    reportId,
    report: { ...report, serverAtMs: report.serverAt.toMillis() },
    loadImage
  });
  const path = storagePaths.reportPdf(cid, siteId, reportId);
  await bucket().file(path).save(buf, { contentType: 'application/pdf', resumable: false });
  return { buf, path, site: s };
}

/** The email body for a report (the PDF with photos is attached). */
export function reportEmailHtml(report: ReportDoc, site: SiteDoc, reportId: string) {
  const tz = site.timeZone ?? 'America/New_York';
  const rows = report.templateSnapshot.fields
    .map((f) => {
      const t = valueText(f, report.values[f.id], tz);
      return t === null ? '' : row(f.label, t);
    })
    .join('');
  const photos = photoPathsIn(report.templateSnapshot.fields, report.values).length;
  return shell(
    `${report.type}: ${report.title}`,
    `<p style="margin:0 0 12px"><b>${esc(site.name)}</b><br>
     ${esc(fmtTime(report.serverAt.toMillis(), tz))} · ${esc(report.officerName)} · Priority <b>${esc(report.priority)}</b></p>
     ${table(rows)}
     <p style="color:#6b7280;font-size:12px;margin-top:12px">${photos ? `${photos} photo(s) and signatures are in the attached PDF. ` : ''}Report #${esc(reportId.slice(0, 10))}</p>`
  );
}

export async function emailReportTo(cid: string, siteId: string, reportId: string, report: ReportDoc, extraTo: string[] = []) {
  const { path, site } = await renderReportPdf(cid, siteId, reportId, report);
  const to = [...(await siteRecipients(cid, siteId, site)), ...extraTo];
  const id = await queueMail({
    cid,
    to,
    subject: `[${site.name}] ${report.type}: ${report.title}`,
    html: reportEmailHtml(report, site, reportId),
    attachments: [{ filename: `${report.type}-${reportId.slice(0, 8)}.pdf`.replace(/[^\w.-]+/g, '_'), storagePath: path, contentType: 'application/pdf' }]
  });
  if (id) await db.doc(paths.siteDoc(cid, siteId, 'reports', reportId)).update({ emailedAt: FieldValue.serverTimestamp() });
  return id ? to.length : 0;
}

export const amendReport = callable('amendReport', async (input, c) => {
  requireManages(c, input.siteId);
  const me = await requireActiveCaller(c);
  const cid = c.claims.cid;
  const { ref, report } = await loadReport(cid, input.siteId, input.reportId);
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  if (input.title !== undefined && input.title !== report.title) {
    before.title = report.title;
    after.title = input.title;
  }
  if (input.priority !== undefined && input.priority !== report.priority) {
    before.priority = report.priority;
    after.priority = input.priority;
  }
  if (input.values) {
    const values = buildReportValuesSchema(report.templateSnapshot.fields).parse({ ...report.values, ...input.values });
    const prefix = `companies/${cid}/sites/${input.siteId}/reports/${input.reportId}/`;
    if (photoPathsIn(report.templateSnapshot.fields, values).some((p) => !p.startsWith(prefix))) fail('input/invalid', 'Photo is not part of this report.');
    before.values = report.values;
    after.values = values;
  }
  if (!Object.keys(after).length) fail('input/invalid', 'Nothing changed.');
  const revRef = db.collection(paths.reportRevisions(cid, input.siteId, input.reportId)).doc();
  await db.runTransaction(async (tx) => {
    tx.create(revRef, { by: c.uid, byName: me.name, at: FieldValue.serverTimestamp(), reason: input.reason, before, after });
    tx.update(ref, { ...after, status: 'amended', reviewedBy: c.uid, reviewedAt: FieldValue.serverTimestamp() });
  });
  await audit(cid, { by: c.uid, action: 'report.amend', target: input.reportId, siteId: input.siteId, detail: { reason: input.reason } });
  return { revisionId: revRef.id };
});

export const setClientVisible = callable('setClientVisible', async (input, c) => {
  requireManages(c, input.siteId);
  const me = await requireActiveCaller(c);
  const cid = c.claims.cid;
  const { ref, report } = await loadReport(cid, input.siteId, input.reportId);
  if (report.clientVisible === input.clientVisible) return { ok: true };
  await db.runTransaction(async (tx) => {
    tx.create(db.collection(paths.reportRevisions(cid, input.siteId, input.reportId)).doc(), {
      by: c.uid,
      byName: me.name,
      at: FieldValue.serverTimestamp(),
      reason: input.clientVisible ? 'Shared with client' : 'Hidden from client',
      before: { clientVisible: report.clientVisible },
      after: { clientVisible: input.clientVisible }
    });
    tx.update(ref, { clientVisible: input.clientVisible, ...(report.status === 'submitted' ? { status: 'reviewed', reviewedBy: c.uid, reviewedAt: FieldValue.serverTimestamp() } : {}) });
  });
  return { ok: true };
});

export const emailReport = callable(
  'emailReport',
  async (input, c) => {
    requireManages(c, input.siteId);
    const cid = c.claims.cid;
    const { report } = await loadReport(cid, input.siteId, input.reportId);
    const queued = await emailReportTo(cid, input.siteId, input.reportId, report, input.extraTo);
    if (!queued) fail('input/invalid', 'No email addresses are set for this property. Add them under Property settings.');
    await audit(cid, { by: c.uid, action: 'report.email', target: input.reportId, siteId: input.siteId });
    return { queued };
  },
  { memory: '512MiB', timeoutSeconds: 120 }
);

export const exportReportPdf = callable(
  'exportReportPdf',
  async (input, c) => {
    const cid = c.claims.cid;
    const { report } = await loadReport(cid, input.siteId, input.reportId);
    const canSee =
      (c.claims.role !== 'client' && (isCompanyWide(c) || c.claims.sites.includes(input.siteId))) ||
      (c.claims.role === 'client' && c.claims.sites.includes(input.siteId) && report.clientVisible);
    if (!canSee) fail('perm/denied');
    const { buf } = await renderReportPdf(cid, input.siteId, input.reportId, report);
    return { fileName: `${report.type}-${input.reportId.slice(0, 8)}.pdf`.replace(/[^\w.-]+/g, '_'), base64: buf.toString('base64') };
  },
  { memory: '512MiB', timeoutSeconds: 120 }
);

export const publishTemplate = callable('publishTemplate', async (input, c) => {
  const cid = c.claims.cid;
  const t = input.template;
  if (t.siteId === null) requireRole(c, ['admin', 'manager']);
  else requireManages(c, t.siteId);
  const me = await requireActiveCaller(c);
  const col = db.collection(paths.reportTemplates(cid));
  const ref = input.templateId ? col.doc(input.templateId) : col.doc();
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (input.templateId && !snap.exists) fail('input/invalid', 'Template not found.');
    const prev = snap.data() as TemplateDoc | undefined;
    if (prev && prev.siteId !== t.siteId && !isCompanyWide(c)) fail('perm/denied');
    const version = (prev?.version ?? 0) + 1;
    const now = FieldValue.serverTimestamp();
    tx.set(ref, { ...t, version, updatedAt: now, updatedBy: me.name, ...(prev ? {} : { createdAt: now }) }, { merge: false });
    tx.set(db.doc(paths.reportTemplateVersion(cid, ref.id, version)), { ...t, version, publishedAt: now, publishedBy: me.name });
    return { templateId: ref.id, version };
  });
});
