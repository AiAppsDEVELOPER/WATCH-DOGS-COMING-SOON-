// Inputs and outputs of the Cloud Functions the app calls directly (callable functions).
// The app imports these to type its calls; each function parses its input with the same schema.

import { z } from 'zod';
import type { AwdClaims } from '../claims.js';
import { zCompanyCode, zDeviceId, zEmail, zEmployeeId, zId, zPin, zShortText } from './common.js';
import { zCreateUser, zUpdateUser } from './org.js';
import { zCancelRun, zFinishRun, zStartRun } from './patrol.js';
import { zAmendReport, zEmailReport, zExportReportPdf, zSetClientVisible, zTemplateInput } from './reports.js';

/** Create a template (no templateId) or publish a new version of one. */
export const zPublishTemplate = z.object({ templateId: zId.optional(), template: zTemplateInput });
import { zCancelAlert, zResolveAlert } from './safety.js';

/* ---------------------------------- auth ---------------------------------- */
export const zPinSignIn = z.object({
  companyCode: zCompanyCode,
  employeeId: zEmployeeId,
  pin: zPin,
  deviceId: zDeviceId
});
export type PinSignInInput = z.infer<typeof zPinSignIn>;
export interface PinSignInResult {
  /** pass to signInWithCustomToken */
  token: string;
}

/* ---------------------------------- admin --------------------------------- */
export const zSetPin = z.object({ uid: zId, pin: zPin });
export const zDeactivateUser = z.object({ uid: zId, reason: zShortText.pipe(z.string().min(3)) });
export const zRegisterPushToken = z.object({ token: z.string().min(20).max(4096), platform: z.enum(['android', 'ios', 'web']) });
export const zDecodeSunTag = z.object({
  siteId: zId,
  picc: z.string().regex(/^[0-9A-F]{32}$/),
  cmac: z.string().regex(/^[0-9A-F]{16}$/)
});
export const zInviteClient = z.object({ email: zEmail, name: z.string().trim().min(1).max(80), siteIds: z.array(zId).min(1).max(10) });

/* ------------------------------ function table ---------------------------- */
/** Every callable function: name → input schema. Functions register from this table. */
export const CALLABLES = {
  pinSignIn: zPinSignIn,
  createUser: zCreateUser,
  updateUser: zUpdateUser,
  setPin: zSetPin,
  deactivateUser: zDeactivateUser,
  inviteClient: zInviteClient,
  startRun: zStartRun,
  finishRun: zFinishRun,
  cancelRun: zCancelRun,
  amendReport: zAmendReport,
  setClientVisible: zSetClientVisible,
  emailReport: zEmailReport,
  exportReportPdf: zExportReportPdf,
  publishTemplate: zPublishTemplate,
  cancelAlert: zCancelAlert,
  resolveAlert: zResolveAlert,
  registerPushToken: zRegisterPushToken,
  decodeSunTag: zDecodeSunTag
} as const;
export type CallableName = keyof typeof CALLABLES;
export type CallableInput<N extends CallableName> = z.input<(typeof CALLABLES)[N]>;

export interface CallableResults {
  pinSignIn: PinSignInResult;
  createUser: { uid: string };
  updateUser: { ok: true };
  setPin: { ok: true };
  deactivateUser: { ok: true };
  inviteClient: { uid: string };
  startRun: { runId: string };
  finishRun: { status: 'completed' | 'incomplete'; missed: string[] };
  cancelRun: { ok: true };
  amendReport: { revisionId: string };
  setClientVisible: { ok: true };
  emailReport: { queued: number };
  exportReportPdf: { fileName: string; base64: string };
  publishTemplate: { templateId: string; version: number };
  cancelAlert: { ok: true };
  resolveAlert: { ok: true };
  registerPushToken: { ok: true };
  decodeSunTag: { tagUid: string; counter: number };
}

/** Plain error codes a function can return; the app shows the matching message. */
export const CALLABLE_ERRORS = {
  'auth/locked': 'Too many wrong PINs. Try again in 15 minutes or ask your supervisor.',
  'auth/bad-credentials': 'Company code, Employee ID or PIN is wrong.',
  'auth/rate-limited': 'Too many sign-in attempts from this phone. Wait a few minutes.',
  'auth/inactive': 'Your account is turned off. Contact your supervisor.',
  'perm/denied': "You don't have access to do that.",
  'input/invalid': 'Some information is missing or wrong.',
  'state/conflict': 'This was changed by someone else. Refresh and try again.'
} as const;
export type CallableErrorCode = keyof typeof CALLABLE_ERRORS;

export type { AwdClaims };
