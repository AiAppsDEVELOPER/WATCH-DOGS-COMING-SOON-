// The inbox: how the phone sends things that must work with no signal.
//
// 1. The phone writes companies/{cid}/inbox/{clientId} with the Firestore SDK. With no signal,
//    Firestore keeps it on the phone and sends it when signal returns.
// 2. Security rules only check the basics: it's yours, for your property, status "pending",
//    and createdAt is the server's clock.
// 3. A Cloud Function checks everything else, writes the real record (scan, report, alert),
//    then marks the inbox item accepted or rejected with a reason the app shows the officer.
// Using clientId as the document id means a retried send can never create two records.

import { z } from 'zod';
import { INBOX_STATUSES, type InboxKind, type InboxStatus } from '../constants.js';
import { type TimestampLike, zClientId, zId, zStoragePath } from './common.js';
import { zScanPayload } from './patrol.js';
import { zReportPayload } from './reports.js';
import { zAlertPayload } from './safety.js';

export const zScanPhotoPayload = z.object({
  siteId: zId,
  /** the scan's clientId this photo belongs to */
  scanClientId: zClientId,
  photoPath: zStoragePath
});

export const zInboxItem = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('scan'), payload: zScanPayload }),
  z.object({ kind: z.literal('report'), payload: zReportPayload }),
  z.object({ kind: z.literal('alert'), payload: zAlertPayload }),
  z.object({ kind: z.literal('scanPhoto'), payload: zScanPhotoPayload })
]);
export type InboxItem = z.infer<typeof zInboxItem>;

/** Inbox reasons the app turns into plain messages for the officer. */
export const INBOX_REJECT_REASONS = {
  bad_payload: 'Something in this entry was invalid. Try again.',
  not_assigned: "You're not assigned to this property.",
  unknown_tag: "This tag isn't registered at your property.",
  tag_inactive: 'This checkpoint is turned off.',
  tag_replay: 'This tag tap was already used. Tap the tag again.',
  tag_signature: "This tag couldn't be verified. Tell your supervisor.",
  off_property: "You weren't on the property when you scanned.",
  gps_required: 'This property needs GPS on for scans. Turn on location and scan again.',
  run_closed: 'That patrol was already closed.',
  wrong_order: 'Scan the checkpoints in order for this tour.',
  not_in_tour: "This checkpoint isn't part of the patrol you started.",
  template_changed: 'The report form changed. Open it again to resend.',
  account_inactive: 'Your account is turned off. Contact your supervisor.',
  not_allowed: "Your role can't send this.",
  photo_missing: 'The photo never finished uploading. Take it again.'
} as const;
export type InboxRejectReason = keyof typeof INBOX_REJECT_REASONS;

export interface InboxDoc {
  kind: InboxKind;
  /** the person who wrote it; must match the sign-in */
  uid: string;
  siteId: string;
  payload: unknown;
  status: InboxStatus;
  createdAt: TimestampLike;
  processedAt?: TimestampLike;
  /** id of the record the server created */
  resultId?: string;
  reason?: InboxRejectReason;
  /** extra notes the server attaches, e.g. "late_sync", "clock_skew", "duplicate" */
  flags?: string[];
}
export const INBOX_STATUS_VALUES = INBOX_STATUSES;
