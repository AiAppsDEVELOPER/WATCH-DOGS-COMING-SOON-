// Message board, post & escalation orders, emergency contacts, pass-downs and briefing acks.

import { z } from 'zod';
import { MESSAGE_PRIORITIES, PASSDOWN_STATUSES, POST_ORDER_CATEGORIES, type PassdownStatus } from '../constants.js';
import { type TimestampLike, zId, zLongText, zName, zNote, zPhone, zShortText, zTitle } from './common.js';

/* --------------------------------- messages ------------------------------- */
export const zMessageInput = z.object({
  siteId: zId,
  title: zTitle,
  body: zLongText.pipe(z.string().min(1)),
  priority: z.enum(MESSAGE_PRIORITIES).default('Normal'),
  /** officers must tap "I've read this" */
  requireRead: z.boolean().default(false),
  pinned: z.boolean().default(false)
});
export type MessageInput = z.infer<typeof zMessageInput>;

export interface MessageDoc extends MessageInput {
  fromId: string;
  fromName: string;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
}
/** messages/{id}/reads/{uid} — one per officer, written by that officer only */
export interface MessageReadDoc {
  at: TimestampLike;
  name: string;
}

/* ------------------------------- post orders ------------------------------ */
export const zPostOrderInput = z.object({
  siteId: zId,
  title: zTitle,
  category: z.enum(POST_ORDER_CATEGORIES).default('Post Orders'),
  body: zLongText.pipe(z.string().min(1)),
  order: z.number().int().min(0).max(999).default(0)
});
export type PostOrderInput = z.infer<typeof zPostOrderInput>;

export interface PostOrderDoc extends PostOrderInput {
  /** bumped on every edit; officers must acknowledge the new version */
  version: number;
  updatedAt: TimestampLike;
  updatedBy: string;
}
/** postOrders/{id}/acks/{uid} */
export interface PostOrderAckDoc {
  version: number;
  at: TimestampLike;
  name: string;
}

/* -------------------------------- contacts -------------------------------- */
export const zContactInput = z.object({
  siteId: zId,
  name: zName,
  phone: zPhone,
  note: zShortText.default(''),
  order: z.number().int().min(0).max(999).default(0)
});
export type ContactInput = z.infer<typeof zContactInput>;

/* -------------------------------- pass-downs ------------------------------ */
export const zPassdownCreate = z.object({
  siteId: zId,
  toId: zId,
  items: z
    .array(z.object({ name: z.string().trim().min(1).max(60), handed: z.boolean() }))
    .max(30),
  notes: zNote.default('')
});
export const zPassdownConfirm = z.object({
  status: z.enum(['confirmed', 'disputed']),
  received: z.array(z.string().max(60)).max(30),
  missing: z.array(z.string().max(60)).max(30),
  confirmNote: zNote.default('')
});

export interface PassdownDoc {
  siteId: string;
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  items: { name: string; handed: boolean }[];
  notes: string;
  at: TimestampLike;
  status: PassdownStatus;
  received?: string[];
  missing?: string[];
  confirmNote?: string;
  confirmedAt?: TimestampLike;
}
export const PASSDOWN_STATUS_VALUES = PASSDOWN_STATUSES;

/* ----------------------------- briefing acks ------------------------------ */
/** briefingAcks/{uid}_{shiftId}: "I've read the briefing" once per officer per shift */
export interface BriefingAckDoc {
  uid: string;
  siteId: string;
  shiftId: string;
  at: TimestampLike;
}
export const briefingAckId = (uid: string, shiftId: string) => `${uid}_${shiftId}`;
