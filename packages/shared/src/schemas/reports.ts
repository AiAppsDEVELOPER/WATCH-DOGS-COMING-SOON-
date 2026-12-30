// Report templates and reports. A report stores a snapshot of the template it was written on,
// so editing a template never breaks old reports.

import { z, type ZodTypeAny } from 'zod';
import { LIMITS, REPORT_PRIORITIES, REPORT_STATUSES, type ReportPriority, type ReportStatus } from '../constants.js';
import {
  type TimestampLike,
  zEpochMs,
  zGpsFix,
  zId,
  zLongText,
  zShortText,
  zStoragePath,
  zTitle
} from './common.js';

/* -------------------------------- templates ------------------------------- */
export const FIELD_TYPES = [
  'section',
  'text',
  'textarea',
  'number',
  'datetime',
  'select',
  'yesno',
  'checkbox',
  'livephoto',
  'galleryphoto',
  'signature'
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  section: 'Heading / instructions',
  text: 'Short text',
  textarea: 'Narrative (long text)',
  number: 'Number',
  datetime: 'Date & time',
  select: 'Dropdown',
  yesno: 'Yes / No',
  checkbox: 'Checkbox',
  livephoto: 'Live photo (camera only)',
  galleryphoto: 'Gallery photo',
  signature: 'Signature'
};

export const zTemplateField = z
  .object({
    id: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/, 'Field id: letters, numbers, underscore'),
    type: z.enum(FIELD_TYPES),
    label: zShortText.pipe(z.string().min(1).max(200)),
    help: zShortText.optional(),
    required: z.boolean().default(false),
    options: z.array(z.string().trim().min(1).max(120)).max(LIMITS.selectOptionsMax).optional(),
    /** photo fields: how many photos allowed */
    maxPhotos: z.number().int().min(1).max(LIMITS.photosPerReport).optional(),
    /** number fields */
    min: z.number().optional(),
    max: z.number().optional()
  })
  .refine((f) => f.type !== 'select' || (f.options && f.options.length > 0), {
    path: ['options'],
    message: 'A dropdown needs at least one option.'
  });
export type TemplateField = z.infer<typeof zTemplateField>;

export const zTemplateInput = z
  .object({
    /** null = available at every property */
    siteId: zId.nullable(),
    name: zTitle,
    /** shown as the report type, e.g. Incident, Daily Activity */
    type: zTitle,
    description: zShortText.default(''),
    /** only supervisors and managers can file it (inspections) */
    managersOnly: z.boolean().default(false),
    /** sort order in the "new report" list */
    order: z.number().int().min(0).max(999).default(100),
    defaultPriority: z.enum(REPORT_PRIORITIES).default('Normal'),
    /** clients see reports from this template by default */
    clientVisibleByDefault: z.boolean().default(true),
    /** email the property manager as soon as one is submitted */
    emailOnSubmit: z.boolean().default(false),
    fields: z.array(zTemplateField).min(1).max(LIMITS.templateFieldsMax),
    active: z.boolean().default(true)
  })
  .refine((t) => new Set(t.fields.map((f) => f.id)).size === t.fields.length, {
    path: ['fields'],
    message: 'Two fields have the same id.'
  });
export type TemplateInput = z.infer<typeof zTemplateInput>;

/** reportTemplates/{id}/versions/{version}: every published version is kept, so a report written
 *  offline on an older version can still be checked after the template changes. */
export interface TemplateVersionDoc extends TemplateInput {
  version: number;
  publishedAt: TimestampLike;
  publishedBy: string;
}

export interface TemplateDoc extends TemplateInput {
  version: number;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
  updatedBy: string;
}

/** The value schema for one field type. Photos and signatures are Storage paths. */
function fieldValueSchema(f: TemplateField): ZodTypeAny | null {
  switch (f.type) {
    case 'section':
      return null; // headings hold no value
    case 'text':
      return zShortText;
    case 'textarea':
      return zLongText;
    case 'number': {
      let n = z.number().finite();
      if (f.min !== undefined) n = n.min(f.min);
      if (f.max !== undefined) n = n.max(f.max);
      return n;
    }
    case 'datetime':
      return zEpochMs;
    case 'select':
      return z.enum((f.options ?? ['']) as [string, ...string[]]);
    case 'yesno':
      return z.enum(['Yes', 'No']);
    case 'checkbox':
      return z.boolean();
    case 'livephoto':
    case 'galleryphoto':
      return z.array(zStoragePath).max(f.maxPhotos ?? LIMITS.photosPerReport);
    case 'signature':
      return zStoragePath;
  }
}

/**
 * Builds the checker for a report's answers from its template.
 * Unknown keys are rejected; required fields must have a non-empty value.
 */
export function buildReportValuesSchema(fields: TemplateField[]) {
  const shape: Record<string, ZodTypeAny> = {};
  for (const f of fields) {
    const s = fieldValueSchema(f);
    if (!s) continue;
    if (f.required) {
      shape[f.id] =
        f.type === 'livephoto' || f.type === 'galleryphoto'
          ? (s as z.ZodArray<ZodTypeAny>).min(1, `${f.label} needs a photo`)
          : f.type === 'checkbox'
            ? s
            : s.refine((v: unknown) => v !== '' && v != null, `${f.label} is required`);
    } else {
      shape[f.id] = s.optional();
    }
  }
  return z.object(shape).strict();
}

/** Every Storage path a report's answers point to (photos and signatures). */
export function photoPathsIn(fields: TemplateField[], values: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const f of fields) {
    const v = values[f.id];
    if ((f.type === 'livephoto' || f.type === 'galleryphoto') && Array.isArray(v)) out.push(...(v as string[]));
    if (f.type === 'signature' && typeof v === 'string') out.push(v);
  }
  return out;
}

/* --------------------------------- reports -------------------------------- */
/** What the phone sends (through the inbox). The server checks values against the template. */
export const zReportPayload = z.object({
  siteId: zId,
  templateId: zId,
  templateVersion: z.number().int().min(1),
  title: zTitle,
  priority: z.enum(REPORT_PRIORITIES),
  values: z.record(z.unknown()),
  deviceAt: zEpochMs,
  gps: zGpsFix.optional()
});
export type ReportPayload = z.infer<typeof zReportPayload>;

export const zAmendReport = z.object({
  siteId: zId,
  reportId: zId,
  title: zTitle.optional(),
  priority: z.enum(REPORT_PRIORITIES).optional(),
  values: z.record(z.unknown()).optional(),
  /** why it was changed — kept in the revision history */
  reason: zShortText.pipe(z.string().min(3))
});

export const zSetClientVisible = z.object({ siteId: zId, reportId: zId, clientVisible: z.boolean() });
export const zEmailReport = z.object({ siteId: zId, reportId: zId, extraTo: z.array(z.string().email()).max(10).default([]) });
export const zExportReportPdf = z.object({ siteId: zId, reportId: zId });

export interface ReportDoc {
  siteId: string;
  templateId: string;
  templateVersion: number;
  templateSnapshot: { name: string; type: string; fields: TemplateField[] };
  type: string;
  title: string;
  priority: ReportPriority;
  values: Record<string, unknown>;
  photoPaths: string[];
  officerId: string;
  officerName: string;
  status: ReportStatus;
  clientVisible: boolean;
  deviceAt: TimestampLike;
  serverAt: TimestampLike;
  lat?: number;
  lng?: number;
  emailedAt?: TimestampLike;
  reviewedBy?: string;
  reviewedAt?: TimestampLike;
  clientId: string;
}

export interface ReportRevisionDoc {
  by: string;
  byName: string;
  at: TimestampLike;
  reason: string;
  before: Partial<Pick<ReportDoc, 'title' | 'priority' | 'values' | 'clientVisible'>>;
  after: Partial<Pick<ReportDoc, 'title' | 'priority' | 'values' | 'clientVisible'>>;
}

export const REPORT_STATUS_VALUES = REPORT_STATUSES;
