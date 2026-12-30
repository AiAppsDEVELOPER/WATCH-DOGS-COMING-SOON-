// Apex Watch Dogs v2 — every Firestore and Storage path in one place.
// The app, Cloud Functions, rules tests and the migration script all build paths with these,
// so a typo can never send data to the wrong collection.

const seg = (s: string, what: string): string => {
  if (!s || s.includes('/') || s === '.' || s === '..' || s.startsWith('__')) {
    throw new Error(`Invalid ${what}: "${s}"`);
  }
  return s;
};

export const paths = {
  /* company level */
  company: (cid: string) => `companies/${seg(cid, 'companyId')}`,
  users: (cid: string) => `${paths.company(cid)}/users`,
  user: (cid: string, uid: string) => `${paths.users(cid)}/${seg(uid, 'uid')}`,
  reportTemplates: (cid: string) => `${paths.company(cid)}/reportTemplates`,
  reportTemplate: (cid: string, id: string) => `${paths.reportTemplates(cid)}/${seg(id, 'templateId')}`,
  reportTemplateVersion: (cid: string, id: string, v: number) => `${paths.reportTemplate(cid, id)}/versions/${v}`,
  disabled: (cid: string, uid: string) => `${paths.company(cid)}/disabled/${seg(uid, 'uid')}`,
  inbox: (cid: string) => `${paths.company(cid)}/inbox`,
  inboxItem: (cid: string, id: string) => `${paths.inbox(cid)}/${seg(id, 'inboxId')}`,
  auditLog: (cid: string) => `${paths.company(cid)}/auditLog`,

  /* site level */
  sites: (cid: string) => `${paths.company(cid)}/sites`,
  site: (cid: string, sid: string) => `${paths.sites(cid)}/${seg(sid, 'siteId')}`,
  siteSub: (cid: string, sid: string, sub: SiteCollection) => `${paths.site(cid, sid)}/${sub}`,
  siteDoc: (cid: string, sid: string, sub: SiteCollection, id: string) =>
    `${paths.siteSub(cid, sid, sub)}/${seg(id, 'docId')}`,
  reportRevisions: (cid: string, sid: string, rid: string) =>
    `${paths.siteDoc(cid, sid, 'reports', rid)}/revisions`,
  messageReads: (cid: string, sid: string, mid: string) =>
    `${paths.siteDoc(cid, sid, 'messages', mid)}/reads`,
  postOrderAcks: (cid: string, sid: string, pid: string) =>
    `${paths.siteDoc(cid, sid, 'postOrders', pid)}/acks`,

  /* server-only (top level, no app access) */
  pinCredential: (cid: string, uid: string) => `_private/pins/byUser/${seg(cid, 'companyId')}_${seg(uid, 'uid')}`,
  employeeIndex: (cid: string, employeeId: string) =>
    `_private/employees/byId/${seg(cid, 'companyId')}_${seg(employeeId.toUpperCase(), 'employeeId')}`,
  companyCode: (code: string) => `_private/companyCodes/byCode/${seg(code.toUpperCase(), 'companyCode')}`,
  rateLimit: (key: string) => `_private/rateLimits/byKey/${seg(key, 'rateLimitKey')}`,
  tagKey: (cid: string, cpId: string) => `_private/tagKeys/byCheckpoint/${seg(cid, 'companyId')}_${seg(cpId, 'checkpointId')}`,
  mail: () => `_private/mail/queue`
} as const;

export const SITE_COLLECTIONS = [
  'checkpoints',
  'tours',
  'tourRuns',
  'scans',
  'reports',
  'messages',
  'postOrders',
  'contacts',
  'passdowns',
  'alerts',
  'locations',
  'briefingAcks',
  'shiftSummaries'
] as const;
export type SiteCollection = (typeof SITE_COLLECTIONS)[number];

/* Firebase Storage — every photo lives under its company and site, so storage rules can check both. */
export const storagePaths = {
  reportPhoto: (cid: string, sid: string, rid: string, file: string) =>
    `companies/${seg(cid, 'companyId')}/sites/${seg(sid, 'siteId')}/reports/${seg(rid, 'reportId')}/${seg(file, 'file')}`,
  scanPhoto: (cid: string, sid: string, scanClientId: string, file: string) =>
    `companies/${seg(cid, 'companyId')}/sites/${seg(sid, 'siteId')}/scans/${seg(scanClientId, 'scanId')}/${seg(file, 'file')}`,
  checkpointPhoto: (cid: string, sid: string, cpId: string, file: string) =>
    `companies/${seg(cid, 'companyId')}/sites/${seg(sid, 'siteId')}/checkpoints/${seg(cpId, 'checkpointId')}/${seg(file, 'file')}`,
  reportPdf: (cid: string, sid: string, rid: string) =>
    `companies/${seg(cid, 'companyId')}/sites/${seg(sid, 'siteId')}/exports/${seg(rid, 'reportId')}.pdf`,
  companyLogo: (cid: string) => `companies/${seg(cid, 'companyId')}/branding/logo`
} as const;
