// Checkpoints, tours, patrols (tour runs) and scans.

import { z } from 'zod';
import { LIMITS, RUN_STATUSES, TAG_TYPES, type RunStatus, type TagType } from '../constants.js';
import { isValidTagUid, normalizeTagUid } from '../nfc.js';
import {
  type TimestampLike,
  zClientId,
  zEpochMs,
  zGpsFix,
  zId,
  zLat,
  zLng,
  zName,
  zNote,
  zShortText
} from './common.js';

/* ------------------------------- checkpoints ------------------------------ */
export const zTagUid = z
  .string()
  .transform(normalizeTagUid)
  .refine(isValidTagUid, 'Not a valid NFC tag serial number');

export const zCheckpointInput = z
  .object({
    siteId: zId,
    name: zName,
    tagType: z.enum(TAG_TYPES).default('uid'),
    /** plain tags: the serial read when the supervisor registered it. Secure tags: filled by the server. */
    tagUid: zTagUid.optional(),
    lat: zLat.optional(),
    lng: zLng.optional(),
    instructions: zShortText.default(''),
    requirePhoto: z.boolean().default(false),
    active: z.boolean().default(true)
  })
  .refine((c) => c.tagType === 'sun' || !!c.tagUid, { path: ['tagUid'], message: 'Scan the tag to register it.' });
export type CheckpointInput = z.infer<typeof zCheckpointInput>;

export interface CheckpointDoc {
  siteId: string;
  name: string;
  tagType: TagType;
  tagUid?: string;
  lat?: number;
  lng?: number;
  instructions: string;
  requirePhoto: boolean;
  active: boolean;
  /** last accepted scan, for the client portal's "last scanned" list */
  lastScanAt?: TimestampLike;
  lastScanBy?: string;
  /** secure tags: highest tap counter seen (replays must be higher) */
  sunCounter?: number;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
}

/* ---------------------------------- tours --------------------------------- */
export const zTourWindow = z.object({
  /** minutes after midnight, property's time zone */
  startMin: z.number().int().min(0).max(1439),
  endMin: z.number().int().min(1).max(1440)
});

export const zTourInput = z.object({
  siteId: zId,
  name: zName,
  checkpointIds: z.array(zId).min(1).max(LIMITS.checkpointsPerTour),
  /** checkpoints must be scanned in this order */
  ordered: z.boolean().default(false),
  /** a new patrol is due this often; 0 = on demand only */
  everyMin: z.number().int().min(0).max(24 * 60).default(120),
  /** minutes an officer has to finish a patrol once started */
  allowedMin: z.number().int().min(5).max(24 * 60).default(60),
  /** when the tour is due (empty = all day) */
  windows: z.array(zTourWindow).max(12).default([]),
  active: z.boolean().default(true)
});
export type TourInput = z.infer<typeof zTourInput>;

export interface TourDoc extends TourInput {
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
}

/* -------------------------------- tour runs ------------------------------- */
export const zStartRun = z.object({ siteId: zId, tourId: zId, clientId: zClientId });
export const zFinishRun = z.object({ siteId: zId, runId: zId, note: zNote.optional() });
export const zCancelRun = z.object({ siteId: zId, runId: zId, reason: zShortText.pipe(z.string().min(3)) });

export interface TourRunDoc {
  siteId: string;
  tourId: string;
  tourName: string;
  officerId: string;
  officerName: string;
  status: RunStatus;
  startedAt: TimestampLike;
  dueAt: TimestampLike;
  finishedAt?: TimestampLike;
  /** server-written only */
  checkpointIds: string[];
  scannedIds: string[];
  missed: string[];
  ordered: boolean;
  total: number;
  scannedCount: number;
  note?: string;
}
export const RUN_STATUS_VALUES = RUN_STATUSES;

/* ---------------------------------- scans --------------------------------- */
/** What the phone sends when a tag is tapped. Goes through the inbox (works offline). */
export const zScanPayload = z
  .object({
    siteId: zId,
    runId: zId.optional(),
    /** plain tag: serial number */
    tagUid: zTagUid.optional(),
    /** secure tag: the tap's encrypted data and signature */
    sun: z
      .object({
        picc: z.string().regex(/^[0-9A-F]{32}$/),
        cmac: z.string().regex(/^[0-9A-F]{16}$/)
      })
      .optional(),
    deviceAt: zEpochMs,
    gps: zGpsFix.optional(),
    note: zNote.optional(),
    /** true when the scan was saved with no signal */
    offline: z.boolean().default(false)
  })
  .refine((s) => !!s.tagUid !== !!s.sun, { message: 'A scan needs exactly one of tagUid or sun.' });
export type ScanPayload = z.infer<typeof zScanPayload>;

export type ScanVerifyMethod = 'uid' | 'sun';

export interface ScanDoc {
  siteId: string;
  runId?: string;
  tourId?: string;
  checkpointId: string;
  checkpointName: string;
  officerId: string;
  officerName: string;
  deviceAt: TimestampLike;
  serverAt: TimestampLike;
  lat?: number;
  lng?: number;
  acc?: number;
  onProperty?: boolean;
  note?: string;
  photoPath?: string;
  verify: { method: ScanVerifyMethod; valid: boolean; counter?: number };
  /** reached the server long after the tap (offline) */
  lateSync: boolean;
  /** phone clock far from server clock */
  clockSkew: boolean;
  /** inbox clientId, used to drop duplicates */
  clientId: string;
}
