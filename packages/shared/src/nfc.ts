// Apex Watch Dogs v2 — NFC tag helpers shared by the phone and the server.
//
// Plain tags ("uid"): the phone reads the tag's serial number. Cheap, but the serial isn't secret,
// so a copied tag scans the same. GPS and photo checks back these up.
//
// NTAG 424 DNA tags ("sun"): the tag is programmed with a URL; every tap adds a fresh encrypted
// code (picc) and signature (cmac). Only the server holds the tag's keys, so it can prove the tap
// was real and new (the tap counter must go up). A copied URL is rejected as a replay.

export function normalizeTagUid(serial: unknown): string {
  if (serial == null) return '';
  if (Array.isArray(serial)) {
    return serial
      .map((b) => (Number(b) < 0 ? Number(b) + 256 : Number(b)).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  }
  return String(serial).replace(/[^0-9a-fA-F]/g, '').toUpperCase();
}

/** Plain NFC tag serials are 4, 7 or 10 bytes. */
export function isValidTagUid(uid: string): boolean {
  return /^([0-9A-F]{8}|[0-9A-F]{14}|[0-9A-F]{20})$/.test(uid);
}

export interface SunTap {
  /** encrypted PICC data: tag serial + tap counter, 16 bytes as 32 hex */
  picc: string;
  /** truncated CMAC signature, 8 bytes as 16 hex */
  cmac: string;
}

/**
 * Reads the SUN parameters from the URL an NTAG 424 DNA tag hands the phone.
 * Expected form: https://<host>/t?p=<32 hex>&c=<16 hex>
 * Returns null when the URL isn't a Watch Dogs secure tag.
 */
export function parseSunUrl(url: string): SunTap | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const picc = (u.searchParams.get('p') || '').toUpperCase();
  const cmac = (u.searchParams.get('c') || '').toUpperCase();
  if (!/^[0-9A-F]{32}$/.test(picc) || !/^[0-9A-F]{16}$/.test(cmac)) return null;
  return { picc, cmac };
}

export function isSunTap(x: unknown): x is SunTap {
  if (!x || typeof x !== 'object') return false;
  const t = x as Record<string, unknown>;
  return typeof t.picc === 'string' && /^[0-9A-F]{32}$/.test(t.picc) && typeof t.cmac === 'string' && /^[0-9A-F]{16}$/.test(t.cmac);
}
