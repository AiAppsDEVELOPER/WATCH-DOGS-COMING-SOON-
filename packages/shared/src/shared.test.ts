import { describe, expect, it } from 'vitest';
import {
  buildClaims,
  buildReportValuesSchema,
  distanceM,
  isInsideGeofence,
  normalizeTagUid,
  parseSunUrl,
  paths,
  shiftWindowAt,
  zCreateUser,
  zInboxItem,
  zPinSignIn,
  zScanPayload,
  type TemplateField
} from './index.js';

describe('nfc', () => {
  it('normalizes serials from byte arrays and strings', () => {
    expect(normalizeTagUid([4, -95, 178, 195, 212, 229, -128])).toBe('04A1B2C3D4E580');
    expect(normalizeTagUid('04:a1:b2:c3:d4:e5:80')).toBe('04A1B2C3D4E580');
  });
  it('parses secure tag URLs and rejects others', () => {
    const t = parseSunUrl('https://apexwatchdogs.app/t?p=' + 'ab'.repeat(16) + '&c=' + '12'.repeat(8));
    expect(t).toEqual({ picc: 'AB'.repeat(16), cmac: '12'.repeat(8) });
    expect(parseSunUrl('https://x.com/t?p=zz&c=12')).toBeNull();
    expect(parseSunUrl('not a url')).toBeNull();
  });
});

describe('claims', () => {
  it('locks officers to one post', () => {
    expect(() => buildClaims({ cid: 'apex', role: 'officer', siteIds: ['a', 'b'], cv: 1 })).toThrow();
    expect(buildClaims({ cid: 'apex', role: 'officer', siteIds: ['hw'], cv: 1 }).sites).toEqual(['hw']);
  });
  it('gives admins no site list (they see all)', () => {
    expect(buildClaims({ cid: 'apex', role: 'admin', siteIds: ['hw'], cv: 1 }).sites).toEqual([]);
  });
});

describe('paths', () => {
  it('refuses slashes in ids', () => {
    expect(() => paths.site('apex', 'a/b')).toThrow();
    expect(paths.siteDoc('apex', 'hw', 'scans', 's1')).toBe('companies/apex/sites/hw/scans/s1');
  });
});

describe('geo', () => {
  const fence = { type: 'circle' as const, lat: 26.6406, lng: -80.2049, radiusM: 220 };
  it('measures distance', () => {
    expect(Math.round(distanceM({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }))).toBe(111195);
  });
  it('checks the geofence with accuracy slack', () => {
    expect(isInsideGeofence({ lat: 26.6406, lng: -80.2049 }, fence)).toBe(true);
    const outside = { lat: 26.6436, lng: -80.2049 }; // ~333 m north
    expect(isInsideGeofence(outside, fence)).toBe(false);
    expect(isInsideGeofence(outside, fence, 150)).toBe(true);
  });
});

describe('shift windows (America/New_York)', () => {
  const tz = 'America/New_York';
  it('puts 2 AM in the overnight shift that started the day before', () => {
    const at = Date.UTC(2026, 11, 30, 7, 0); // 2:00 AM EST on Dec 30
    const w = shiftWindowAt(at, '3x8', 7, tz);
    expect(w.id).toBe('2026-12-29_2');
    expect(new Date(w.startMs).toISOString()).toBe('2026-12-30T04:00:00.000Z'); // 11 PM EST Dec 29
    expect(new Date(w.endMs).toISOString()).toBe('2026-12-30T12:00:00.000Z'); // 7 AM EST Dec 30
  });
  it('handles the daylight-saving change', () => {
    const at = Date.UTC(2026, 2, 8, 9, 0); // 5 AM EDT, Mar 8 2026 (spring forward day)
    const w = shiftWindowAt(at, '3x8', 7, tz);
    expect(w.id).toBe('2026-03-07_2');
    expect((w.endMs - w.startMs) / 3600_000).toBe(7); // the lost hour
  });
});

describe('schemas', () => {
  it('validates PIN sign-in', () => {
    expect(zPinSignIn.safeParse({ companyCode: 'apex', employeeId: '1001', pin: '123456', deviceId: 'dev_12345678' }).success).toBe(true);
    expect(zPinSignIn.safeParse({ companyCode: 'apex', employeeId: '1001', pin: '1234', deviceId: 'dev_12345678' }).success).toBe(false);
  });
  it('requires exactly one site for officers', () => {
    const base = { loginType: 'pin', name: 'Officer', role: 'officer', employeeId: '1001', pin: '123456' };
    expect(zCreateUser.safeParse({ ...base, siteIds: ['hw'] }).success).toBe(true);
    expect(zCreateUser.safeParse({ ...base, siteIds: [] }).success).toBe(false);
  });
  it('needs exactly one of tagUid or sun on a scan', () => {
    const base = { siteId: 'hw', deviceAt: Date.UTC(2026, 11, 30) };
    expect(zScanPayload.safeParse({ ...base, tagUid: '04A1B2C3D4E580' }).success).toBe(true);
    expect(zScanPayload.safeParse(base).success).toBe(false);
    expect(zScanPayload.safeParse({ ...base, tagUid: 'XYZ' }).success).toBe(false);
  });
  it('checks inbox items by kind', () => {
    const ok = zInboxItem.safeParse({ kind: 'alert', payload: { siteId: 'hw', kind: 'panic', deviceAt: Date.UTC(2026, 11, 30) } });
    expect(ok.success).toBe(true);
  });
  it('builds report checks from a template', () => {
    const fields: TemplateField[] = [
      { id: 'h', type: 'section', label: 'Details', required: false },
      { id: 'what', type: 'textarea', label: 'What happened', required: true },
      { id: 'police', type: 'yesno', label: 'Police called', required: true },
      { id: 'pics', type: 'livephoto', label: 'Photos', required: false, maxPhotos: 2 }
    ];
    const s = buildReportValuesSchema(fields);
    expect(s.safeParse({ what: 'Gate open', police: 'No' }).success).toBe(true);
    expect(s.safeParse({ what: '', police: 'No' }).success).toBe(false);
    expect(s.safeParse({ what: 'x', police: 'No', hacked: 1 }).success).toBe(false);
    expect(s.safeParse({ what: 'x', police: 'No', pics: ['../../etc/passwd'] }).success).toBe(false);
  });
});
