// Apex Watch Dogs v2 — constants shared by the app, Cloud Functions and rule tests.
// Change a limit here and both the phone and the server follow it.

export const APP_NAME = 'Apex Watch Dogs';
export const SCHEMA_VERSION = 2;

/* ---------------------------------- roles --------------------------------- */
export const ROLES = ['admin', 'manager', 'supervisor', 'officer', 'client'] as const;
export type Role = (typeof ROLES)[number];

/** Roles that work on a property (can scan, write reports, read post orders). */
export const STAFF_ROLES: readonly Role[] = ['supervisor', 'officer'];
/** Roles that can change a property's setup (checkpoints, tours, post orders). */
export const MANAGING_ROLES: readonly Role[] = ['admin', 'manager', 'supervisor'];
/** Roles that see every property in the company without being assigned. */
export const ALL_SITES_ROLES: readonly Role[] = ['admin', 'manager'];

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Admin',
  manager: 'Account manager',
  supervisor: 'Site supervisor',
  officer: 'Officer',
  client: 'Property manager (client)'
};

/* -------------------------------- statuses -------------------------------- */
export const RUN_STATUSES = ['in_progress', 'completed', 'incomplete', 'missed', 'cancelled'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const REPORT_STATUSES = ['submitted', 'reviewed', 'amended'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const REPORT_PRIORITIES = ['Low', 'Normal', 'High', 'Critical'] as const;
export type ReportPriority = (typeof REPORT_PRIORITIES)[number];

export const ALERT_KINDS = ['panic', 'watch_mode', 'off_property', 'missed_tour'] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

export const ALERT_STATUSES = ['open', 'acknowledged', 'resolved', 'cancelled'] as const;
export type AlertStatus = (typeof ALERT_STATUSES)[number];

export const PASSDOWN_STATUSES = ['pending', 'confirmed', 'disputed'] as const;
export type PassdownStatus = (typeof PASSDOWN_STATUSES)[number];

export const INBOX_KINDS = ['scan', 'report', 'alert', 'scanPhoto'] as const;
export type InboxKind = (typeof INBOX_KINDS)[number];

export const INBOX_STATUSES = ['pending', 'accepted', 'rejected'] as const;
export type InboxStatus = (typeof INBOX_STATUSES)[number];

export const MESSAGE_PRIORITIES = ['Normal', 'Important', 'Urgent'] as const;
export type MessagePriority = (typeof MESSAGE_PRIORITIES)[number];

export const POST_ORDER_CATEGORIES = ['Post Orders', 'Escalation', 'Procedure', 'Site Info'] as const;
export type PostOrderCategory = (typeof POST_ORDER_CATEGORIES)[number];

/* --------------------------------- NFC tags ------------------------------- */
/** uid = plain tag, checked by its serial number. sun = NTAG 424 DNA, a new signed code on every tap. */
export const TAG_TYPES = ['uid', 'sun'] as const;
export type TagType = (typeof TAG_TYPES)[number];

/* --------------------------------- limits --------------------------------- */
export const LIMITS = {
  pinLength: 6,
  employeeIdMin: 2,
  employeeIdMax: 12,
  companyCodeMin: 3,
  companyCodeMax: 16,

  /** Wrong PINs before the account locks, and for how long. */
  pinMaxFailures: 5,
  pinLockMinutes: 15,
  /** Sign-in attempts allowed from one device or network address per window. */
  signInAttemptsPerWindow: 20,
  signInWindowMinutes: 15,

  nameMax: 80,
  titleMax: 120,
  shortTextMax: 500,
  longTextMax: 10_000,
  noteMax: 1_000,

  photoMaxBytes: 4 * 1024 * 1024,
  /** Phones shrink photos to this many pixels on the long side before upload. */
  photoMaxEdgePx: 1600,
  photoJpegQuality: 0.8,
  photosPerReport: 10,

  checkpointsPerTour: 100,
  templateFieldsMax: 80,
  selectOptionsMax: 200,

  /** A scan whose phone time is this far from server time is flagged. */
  clockSkewFlagMinutes: 5,
  /** A scan that reaches the server this late after the tap is marked "synced late". */
  lateSyncMinutes: 10,
  /** Two taps of the same tag by the same officer within this time count as one. */
  doubleTapSeconds: 30,
  /** GPS fixes worse than this are kept but not used to judge "on property". */
  gpsMaxUsefulAccuracyM: 150,

  gpsKeepDays: 30,
  checkpointPhotoKeepDays: 90,

  /** Report edits by the officer are allowed this long after sending (photos only). */
  officerReportEditHours: 2,
  /** Seconds the panic button can still be cancelled after it fires. */
  panicCancelSeconds: 10
} as const;

/* ------------------------------ starter lists ----------------------------- */
export const DEFAULT_PASSDOWN_ITEMS = [
  'Post phone & charger',
  'Keys',
  'Radio',
  'Gate remote',
  'Flashlight'
] as const;
