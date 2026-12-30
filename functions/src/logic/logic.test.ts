import { describe, expect, it } from 'vitest';
import { applyScan, finishOutcome, type RunState } from './run.js';
import { decideScan, type ScanFacts } from './scan.js';
import { inWindows, slotCovered, slotJustEnded } from './tourDue.js';

const run = (over: Partial<RunState> = {}): RunState => ({
  officerId: 'off1',
  status: 'in_progress',
  checkpointIds: ['a', 'b', 'c'],
  scannedIds: [],
  ordered: false,
  ...over
});

describe('patrol progress', () => {
  it('scans in any order when not ordered and completes at the end', () => {
    let r = run();
    for (const cp of ['c', 'a']) {
      const out = applyScan(r, cp, 'off1');
      expect(out.ok).toBe(true);
      if (out.ok) r = { ...r, scannedIds: out.scannedIds };
    }
    const last = applyScan(r, 'b', 'off1');
    expect(last.ok && last.complete).toBe(true);
  });
  it('enforces order on ordered tours', () => {
    expect(applyScan(run({ ordered: true }), 'b', 'off1')).toEqual({ ok: false, reason: 'wrong_order' });
    expect(applyScan(run({ ordered: true }), 'a', 'off1').ok).toBe(true);
  });
  it('rejects checkpoints outside the tour, closed runs and other officers', () => {
    expect(applyScan(run(), 'z', 'off1')).toEqual({ ok: false, reason: 'not_in_tour' });
    expect(applyScan(run({ status: 'completed' }), 'a', 'off1')).toEqual({ ok: false, reason: 'run_closed' });
    expect(applyScan(run(), 'a', 'someoneElse')).toEqual({ ok: false, reason: 'run_closed' });
  });
  it('reports missed checkpoints on finish', () => {
    expect(finishOutcome({ checkpointIds: ['a', 'b'], scannedIds: ['a'] })).toEqual({ status: 'incomplete', missed: ['b'] });
    expect(finishOutcome({ checkpointIds: ['a'], scannedIds: ['a'] })).toEqual({ status: 'completed', missed: [] });
  });
});

const NOW = Date.UTC(2026, 11, 30, 15, 0);
const facts = (over: Partial<ScanFacts> = {}): ScanFacts => ({
  officerId: 'off1',
  checkpoint: { id: 'a', active: true, tagType: 'uid' },
  site: { requireGpsOnScan: false, geofence: { type: 'circle', lat: 26.6406, lng: -80.2049, radiusM: 220 } },
  gps: { lat: 26.6406, lng: -80.2049, acc: 10 },
  deviceAtMs: NOW - 2000,
  serverNowMs: NOW,
  offline: false,
  run: null,
  lastScan: null,
  ...over
});

describe('scan decisions', () => {
  it('accepts a normal scan on the property', () => {
    expect(decideScan(facts())).toEqual({ ok: true, onProperty: true, flags: [] });
  });
  it('rejects unknown and switched-off tags', () => {
    expect(decideScan(facts({ checkpoint: null }))).toEqual({ ok: false, reason: 'unknown_tag' });
    expect(decideScan(facts({ checkpoint: { id: 'a', active: false, tagType: 'uid' } }))).toEqual({ ok: false, reason: 'tag_inactive' });
  });
  it('secure tags: needs a valid signature and a higher counter', () => {
    const cp = { id: 'a', active: true, tagType: 'sun' as const, sunCounter: 61 };
    expect(decideScan(facts({ checkpoint: cp }))).toEqual({ ok: false, reason: 'tag_signature' });
    expect(decideScan(facts({ checkpoint: cp, sun: { valid: false, counter: 62 } }))).toEqual({ ok: false, reason: 'tag_signature' });
    expect(decideScan(facts({ checkpoint: cp, sun: { valid: true, counter: 61 } }))).toEqual({ ok: false, reason: 'tag_replay' });
    expect(decideScan(facts({ checkpoint: cp, sun: { valid: true, counter: 62 } })).ok).toBe(true);
  });
  it('GPS required: rejects missing GPS and scans off the property', () => {
    const site = { requireGpsOnScan: true, geofence: { type: 'circle' as const, lat: 26.6406, lng: -80.2049, radiusM: 220 } };
    expect(decideScan(facts({ site, gps: undefined }))).toEqual({ ok: false, reason: 'gps_required' });
    expect(decideScan(facts({ site, gps: { lat: 26.66, lng: -80.2049, acc: 10 } }))).toEqual({ ok: false, reason: 'off_property' });
  });
  it('GPS not required: accepts but flags off-property', () => {
    const d = decideScan(facts({ gps: { lat: 26.66, lng: -80.2049, acc: 10 } }));
    expect(d.ok && d.flags).toContain('off_property');
  });
  it('flags late offline syncs and wrong phone clocks', () => {
    const late = decideScan(facts({ deviceAtMs: NOW - 3600_000, offline: true }));
    expect(late.ok && late.flags).toEqual(['late_sync']);
    const future = decideScan(facts({ deviceAtMs: NOW + 3600_000 }));
    expect(future.ok && future.flags).toContain('clock_skew');
  });
  it('counts a double-tap once', () => {
    const d = decideScan(facts({ lastScan: { id: 's1', officerId: 'off1', serverAtMs: NOW - 5000 } }));
    expect(d.ok && d.duplicateOf).toBe('s1');
  });
  it('a different officer scanning right after is not a duplicate', () => {
    const d = decideScan(facts({ lastScan: { id: 's1', officerId: 'off2', serverAtMs: NOW - 5000 } }));
    expect(d.ok && d.duplicateOf).toBeUndefined();
  });
  it('applies the scan to the patrol', () => {
    const d = decideScan(facts({ run: run() }));
    expect(d.ok && d.run).toEqual({ scannedIds: ['a'], complete: false });
    expect(decideScan(facts({ run: run({ ordered: true }), checkpoint: { id: 'b', active: true, tagType: 'uid' } }))).toEqual({ ok: false, reason: 'wrong_order' });
  });
});

describe('missed tours', () => {
  const tz = 'America/New_York';
  it('finds the 2-hour slot that just ended (local time)', () => {
    const now = Date.UTC(2026, 11, 30, 7, 3); // 2:03 AM EST
    const slot = slotJustEnded(now, tz, { everyMin: 120, windows: [] });
    expect(slot && new Date(slot.startMs).toISOString()).toBe('2026-12-30T05:00:00.000Z'); // 00:00 EST
    expect(slot && new Date(slot.endMs).toISOString()).toBe('2026-12-30T07:00:00.000Z'); // 02:00 EST
  });
  it('checks each slot only right after it ends', () => {
    expect(slotJustEnded(Date.UTC(2026, 11, 30, 7, 45), tz, { everyMin: 120, windows: [] })).toBeNull();
  });
  it('respects overnight windows (22:00–06:00)', () => {
    const win = [{ startMin: 22 * 60, endMin: 6 * 60 }];
    expect(inWindows(23 * 60, win)).toBe(true);
    expect(inWindows(3 * 60, win)).toBe(true);
    expect(inWindows(12 * 60, win)).toBe(false);
    expect(slotJustEnded(Date.UTC(2026, 11, 30, 19, 2), tz, { everyMin: 120, windows: win })).toBeNull(); // 2 PM slot ended
  });
  it('a patrol started inside the slot covers it', () => {
    const slot = { startMs: 1000, endMs: 2000 };
    expect(slotCovered(slot, [1500])).toBe(true);
    expect(slotCovered(slot, [2000, 500])).toBe(false);
  });
});
