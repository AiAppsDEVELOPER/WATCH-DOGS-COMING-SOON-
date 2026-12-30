// Decides whether a checkpoint scan is accepted — pure function, no database, so every rule is unit-tested.
import { isInsideGeofence, LIMITS, type Geofence, type InboxRejectReason } from '@awd/shared';
import { applyScan, type RunState } from './run.js';

export interface ScanFacts {
  officerId: string;
  /** null when no checkpoint at this property has the tag */
  checkpoint: { id: string; active: boolean; tagType: 'uid' | 'sun'; sunCounter?: number } | null;
  site: { geofence?: Geofence; requireGpsOnScan: boolean };
  gps?: { lat: number; lng: number; acc: number };
  /** secure tags only: the result of checking the tap's signature */
  sun?: { valid: boolean; counter: number };
  run?: RunState | null;
  deviceAtMs: number;
  serverNowMs: number;
  offline: boolean;
  /** latest accepted scan of this checkpoint */
  lastScan?: { officerId: string; serverAtMs: number; id: string } | null;
}

export type ScanDecision =
  | {
      ok: true;
      duplicateOf?: string;
      onProperty?: boolean;
      flags: string[];
      run?: { scannedIds: string[]; complete: boolean };
    }
  | { ok: false; reason: InboxRejectReason };

export function decideScan(f: ScanFacts): ScanDecision {
  const cp = f.checkpoint;
  if (!cp) return { ok: false, reason: 'unknown_tag' };
  if (!cp.active) return { ok: false, reason: 'tag_inactive' };

  if (cp.tagType === 'sun') {
    if (!f.sun) return { ok: false, reason: 'tag_signature' }; // secure tag read as a plain serial
    if (!f.sun.valid) return { ok: false, reason: 'tag_signature' };
    if (f.sun.counter <= (cp.sunCounter ?? -1)) return { ok: false, reason: 'tag_replay' };
  }

  // GPS
  let onProperty: boolean | undefined;
  const usable = f.gps && f.gps.acc <= LIMITS.gpsMaxUsefulAccuracyM;
  if (f.gps && f.site.geofence) onProperty = isInsideGeofence(f.gps, f.site.geofence, usable ? f.gps.acc : 0);
  if (f.site.requireGpsOnScan) {
    if (!f.gps) return { ok: false, reason: 'gps_required' };
    if (onProperty === false) return { ok: false, reason: 'off_property' };
  }

  const flags: string[] = [];
  const lagMs = f.serverNowMs - f.deviceAtMs;
  if (lagMs > LIMITS.lateSyncMinutes * 60_000) flags.push('late_sync');
  const skewLimit = LIMITS.clockSkewFlagMinutes * 60_000;
  if (-lagMs > skewLimit || (!f.offline && Math.abs(lagMs) > skewLimit)) flags.push('clock_skew');
  if (f.gps && !usable) flags.push('weak_gps');
  if (onProperty === false) flags.push('off_property');

  // the same officer tapping the same tag again within a few seconds counts once
  if (
    f.lastScan &&
    f.lastScan.officerId === f.officerId &&
    Math.abs(f.deviceAtMs - f.lastScan.serverAtMs) < LIMITS.doubleTapSeconds * 1000 &&
    !f.run
  ) {
    return { ok: true, duplicateOf: f.lastScan.id, onProperty, flags: [...flags, 'duplicate'] };
  }

  if (f.run) {
    const r = applyScan(f.run, cp.id, f.officerId);
    if (!r.ok) return { ok: false, reason: r.reason };
    if (r.alreadyScanned && f.lastScan && f.lastScan.officerId === f.officerId) {
      return { ok: true, duplicateOf: f.lastScan.id, onProperty, flags: [...flags, 'duplicate'] };
    }
    return { ok: true, onProperty, flags, run: { scannedIds: r.scannedIds, complete: r.complete } };
  }

  return { ok: true, onProperty, flags };
}
