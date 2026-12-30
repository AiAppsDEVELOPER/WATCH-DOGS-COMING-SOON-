// Companies, users and properties (sites).

import { z } from 'zod';
import { DEFAULT_PASSDOWN_ITEMS, ROLES } from '../constants.js';
import { MAX_SITE_IDS } from '../claims.js';
import {
  type TimestampLike,
  zCompanyCode,
  zEmail,
  zEmployeeId,
  zGeofence,
  zId,
  zName,
  zPhone,
  zPin,
  zShortText,
  zTimeZone
} from './common.js';

/* --------------------------------- company -------------------------------- */
export const zCompanySettings = z.object({
  name: zName,
  /** officers type this once on a new phone; maps to the company id */
  code: zCompanyCode,
  timeZone: zTimeZone.default('America/New_York'),
  brand: z
    .object({
      primary: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#C8102E'),
      accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#C0C0C0'),
      logoPath: z.string().max(300).optional()
    })
    .default({}),
  replyToEmail: zEmail.optional(),
  fromName: zName.optional()
});
export type CompanySettings = z.infer<typeof zCompanySettings>;

export interface CompanyDoc extends CompanySettings {
  createdAt: TimestampLike;
  plan: 'internal' | 'trial' | 'paid';
  active: boolean;
}

/* ---------------------------------- users --------------------------------- */
const zRole = z.enum(ROLES);

const userBase = z.object({
  name: zName,
  role: zRole,
  siteIds: z.array(zId).max(MAX_SITE_IDS).default([]),
  phone: zPhone.optional(),
  active: z.boolean().default(true)
});

/** Admin creates an officer/supervisor who signs in with Employee ID + PIN. */
export const zCreatePinUser = userBase.extend({
  loginType: z.literal('pin'),
  role: z.enum(['officer', 'supervisor']),
  employeeId: zEmployeeId,
  pin: zPin
});

/** Admin creates a manager/admin/client who signs in with email + password (or invite link). */
export const zCreateEmailUser = userBase.extend({
  loginType: z.literal('email'),
  email: zEmail,
  /** omit to send an invite link instead of setting a temporary password */
  tempPassword: z.string().min(10).max(128).optional()
});

export const zCreateUser = z
  .discriminatedUnion('loginType', [zCreatePinUser, zCreateEmailUser])
  .superRefine((u, ctx) => {
    if (u.role === 'officer' && u.siteIds.length !== 1) {
      ctx.addIssue({ code: 'custom', path: ['siteIds'], message: 'Officers are locked to exactly one post.' });
    }
    if ((u.role === 'supervisor' || u.role === 'client') && u.siteIds.length < 1) {
      ctx.addIssue({ code: 'custom', path: ['siteIds'], message: 'Pick at least one property.' });
    }
  });
export type CreateUserInput = z.infer<typeof zCreateUser>;

export const zUpdateUser = z.object({
  uid: zId,
  name: zName.optional(),
  role: zRole.optional(),
  siteIds: z.array(zId).max(MAX_SITE_IDS).optional(),
  phone: zPhone.nullable().optional(),
  active: z.boolean().optional(),
  /** required when removing someone from a property or deactivating them */
  reason: zShortText.optional()
});
export type UpdateUserInput = z.infer<typeof zUpdateUser>;

export interface UserDoc {
  name: string;
  role: z.infer<typeof zRole>;
  siteIds: string[];
  active: boolean;
  loginType: 'pin' | 'email';
  employeeId?: string;
  email?: string;
  phone?: string;
  /** phones registered for push alerts */
  fcmTokens?: string[];
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
  /** claims version; matches the token's cv */
  cv: number;
}

/* ---------------------------------- sites --------------------------------- */
export const zSiteEmailSettings = z.object({
  to: z.array(zEmail).max(20).default([]),
  /** also email this property's client-portal users */
  includeClients: z.boolean().default(true),
  incidents: z.boolean().default(true),
  allReports: z.boolean().default(false),
  shiftSummary: z.boolean().default(true),
  missedTours: z.boolean().default(false)
});

export const zSiteInput = z.object({
  name: zName,
  address: zShortText.default(''),
  timeZone: zTimeZone.default('America/New_York'),
  geofence: zGeofence.optional(),
  shiftPattern: z.enum(['3x8', '2x12', '1x24']).default('3x8'),
  shiftStartHour: z.number().int().min(0).max(23).default(7),
  tracking: z
    .object({
      on: z.boolean().default(false),
      everyMin: z.number().int().min(1).max(30).default(2),
      /** minutes off the property before supervisors get an alert */
      offAlertMin: z.number().int().min(1).max(120).default(5)
    })
    .default({}),
  passdownItems: z.array(z.string().trim().min(1).max(60)).max(30).default([...DEFAULT_PASSDOWN_ITEMS]),
  email: zSiteEmailSettings.default({}),
  /** NFC scans must come with a GPS fix inside the geofence */
  requireGpsOnScan: z.boolean().default(false),
  active: z.boolean().default(true)
});
export type SiteInput = z.infer<typeof zSiteInput>;

export interface SiteDoc extends SiteInput {
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
  /** written by Cloud Functions when users change; what officers see under Team */
  team?: { uid: string; name: string; role: string; phone?: string }[];
}
