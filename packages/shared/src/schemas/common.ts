// Building blocks for every schema. zod checks data the same way on the phone (forms)
// and on the server (Cloud Functions) — the server's check is the one that counts.

import { z } from 'zod';
import { LIMITS } from '../constants.js';

/** Firestore Timestamp from either SDK (web or admin). Docs read from Firestore carry these. */
export interface TimestampLike {
  toMillis(): number;
}

/** Firestore document ids: no slashes, not "." or "..", not reserved "__x__", max 128. */
export const zId = z
  .string()
  .min(1)
  .max(128)
  .regex(/^(?!\.\.?$)(?!__.*__$)[^/]+$/, 'Invalid id');

/** Ids the phone makes up for offline writes (also the idempotency key). */
export const zClientId = z
  .string()
  .regex(/^[A-Za-z0-9_-]{16,64}$/, 'Invalid client id');

export const zTrimmed = (max: number, min = 0) =>
  z
    .string()
    .transform((s) => s.trim())
    .pipe(z.string().min(min).max(max));

export const zName = zTrimmed(LIMITS.nameMax, 1);
export const zTitle = zTrimmed(LIMITS.titleMax, 1);
export const zShortText = zTrimmed(LIMITS.shortTextMax);
export const zLongText = zTrimmed(LIMITS.longTextMax);
export const zNote = zTrimmed(LIMITS.noteMax);

export const zEmail = z
  .string()
  .trim()
  .toLowerCase()
  .email()
  .max(254);

/** US-style phone, stored as digits only (with optional leading +). */
export const zPhone = z
  .string()
  .transform((s) => s.replace(/[^\d+]/g, ''))
  .pipe(z.string().regex(/^\+?\d{7,15}$/, 'Enter a valid phone number'));

export const zPin = z.string().regex(new RegExp(`^\\d{${LIMITS.pinLength}}$`), `PIN must be ${LIMITS.pinLength} digits`);

export const zEmployeeId = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    new RegExp(`^[A-Z0-9-]{${LIMITS.employeeIdMin},${LIMITS.employeeIdMax}}$`),
    'Employee ID: letters, numbers and dashes only'
  );

export const zCompanyCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    new RegExp(`^[A-Z0-9]{${LIMITS.companyCodeMin},${LIMITS.companyCodeMax}}$`),
    'Company code: letters and numbers only'
  );

/** Milliseconds since 1970 from the phone's clock. Never trusted on its own; kept as "deviceAt". */
export const zEpochMs = z
  .number()
  .int()
  .min(Date.UTC(2024, 0, 1))
  .max(Date.UTC(2100, 0, 1));

export const zLat = z.number().min(-90).max(90);
export const zLng = z.number().min(-180).max(180);
export const zLatLng = z.object({ lat: zLat, lng: zLng });

/** A GPS fix as the phone reports it. */
export const zGpsFix = z.object({
  lat: zLat,
  lng: zLng,
  /** meters */
  acc: z.number().min(0).max(100_000),
  atMs: zEpochMs
});
export type GpsFix = z.infer<typeof zGpsFix>;

export const zGeofence = z.discriminatedUnion('type', [
  z.object({ type: z.literal('circle'), lat: zLat, lng: zLng, radiusM: z.number().min(25).max(10_000) }),
  z.object({ type: z.literal('polygon'), points: z.array(zLatLng).min(3).max(200) })
]);

/** IANA time zone such as America/New_York. */
export const zTimeZone = z.string().refine((tz) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, 'Unknown time zone');

/** A Storage path the app uploaded, checked to sit under the right company and site. */
export const zStoragePath = z
  .string()
  .max(400)
  .regex(/^companies\/[^/]+\/sites\/[^/]+\/(reports|scans|checkpoints)\/[^/]+\/[A-Za-z0-9_.-]+$/, 'Invalid photo path');

export const zDeviceId = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, 'Invalid device id');
