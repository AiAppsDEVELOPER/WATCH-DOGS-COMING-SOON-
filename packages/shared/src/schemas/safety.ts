// Panic / Watch Mode alerts and GPS tracking points.

import { z } from 'zod';
import { ALERT_KINDS, ALERT_STATUSES, type AlertKind, type AlertStatus } from '../constants.js';
import { type TimestampLike, zEpochMs, zGpsFix, zId, zNote, zShortText } from './common.js';

/* ---------------------------------- alerts -------------------------------- */
/** What the phone sends when panic fires or Watch Mode times out. Goes through the inbox. */
export const zAlertPayload = z.object({
  siteId: zId,
  kind: z.enum(['panic', 'watch_mode']),
  deviceAt: zEpochMs,
  gps: zGpsFix.optional(),
  note: zNote.optional()
});
export type AlertPayload = z.infer<typeof zAlertPayload>;

/** The officer cancels within the cancel window ("pressed by mistake"). */
export const zCancelAlert = z.object({ siteId: zId, alertId: zId });

export const zResolveAlert = z.object({
  siteId: zId,
  alertId: zId,
  status: z.enum(['acknowledged', 'resolved']),
  note: zShortText.default('')
});

export interface AlertDoc {
  siteId: string;
  kind: AlertKind;
  status: AlertStatus;
  officerId: string;
  officerName: string;
  deviceAt: TimestampLike;
  serverAt: TimestampLike;
  lat?: number;
  lng?: number;
  acc?: number;
  note?: string;
  /** missed_tour alerts */
  runId?: string;
  tourName?: string;
  acknowledgedBy?: string;
  acknowledgedAt?: TimestampLike;
  resolvedBy?: string;
  resolvedAt?: TimestampLike;
  resolveNote?: string;
  cancelledAt?: TimestampLike;
  /** who was notified, for the audit trail */
  notified?: { uid: string; via: 'push' | 'email' }[];
}
export const ALERT_STATUS_VALUES = ALERT_STATUSES;

/* ------------------------------ GPS tracking ------------------------------ */
/** Written straight to Firestore by the officer's phone while on duty (rules check owner + site). */
export const zLocationWrite = z.object({
  siteId: zId,
  officerId: zId,
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  acc: z.number().min(0).max(100_000),
  deviceAt: zEpochMs,
  event: z.enum(['track', 'scan', 'report', 'signin', 'signout'])
});

export interface LocationDoc {
  siteId: string;
  officerId: string;
  officerName: string;
  lat: number;
  lng: number;
  acc: number;
  deviceAt: TimestampLike;
  serverAt: TimestampLike;
  event: 'track' | 'scan' | 'report' | 'signin' | 'signout';
  /** set by the server trigger */
  onProperty?: boolean;
  /** Firestore TTL deletes the point after this time */
  expireAt: TimestampLike;
}

