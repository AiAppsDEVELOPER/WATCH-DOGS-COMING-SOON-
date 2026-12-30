// Apex Watch Dogs v2 — Firestore rules tests (run against the local emulator).
// Each test signs in as a real role and tries something it should or shouldn't be able to do.

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment
} from '@firebase/rules-unit-testing';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where
} from 'firebase/firestore';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const CID = 'apex';
const HW = 'horizons-west';
const GP = 'grand-palms';
const base = `companies/${CID}/sites`;

let env: RulesTestEnvironment;

const claims = {
  admin: { cid: CID, role: 'admin', sites: [], cv: 1 },
  manager: { cid: CID, role: 'manager', sites: [], cv: 1 },
  supHW: { cid: CID, role: 'supervisor', sites: [HW], cv: 1 },
  offHW: { cid: CID, role: 'officer', sites: [HW], cv: 1 },
  offGP: { cid: CID, role: 'officer', sites: [GP], cv: 1 },
  clientHW: { cid: CID, role: 'client', sites: [HW], cv: 1 },
  otherCompany: { cid: 'rival', role: 'admin', sites: [], cv: 1 }
} as const;
type Who = keyof typeof claims;

const db = (who: Who) => env.authenticatedContext(who, claims[who]).firestore();
const anon = () => env.unauthenticatedContext().firestore();
const clientId = (n = 1) => `cl_${'x'.repeat(16)}_${n}`;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-awd',
    firestore: { rules: readFileSync('../../firebase/firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 }
  });
});
afterAll(async () => env?.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const s = ctx.firestore();
    await setDoc(doc(s, `companies/${CID}`), { name: 'Apex Secured Solutions', code: 'APEX' });
    await setDoc(doc(s, `companies/${CID}/users/offHW`), { name: 'Officer HW', role: 'officer', siteIds: [HW] });
    await setDoc(doc(s, `${base}/${HW}`), { name: 'Horizons West' });
    await setDoc(doc(s, `${base}/${GP}`), { name: 'Grand Palms' });
    await setDoc(doc(s, `${base}/${HW}/checkpoints/cp1`), { siteId: HW, name: 'Pool Gate', tagType: 'uid', tagUid: '04A1B2C3D4E580', instructions: '', requirePhoto: false, active: true });
    await setDoc(doc(s, `${base}/${HW}/reports/visible`), { siteId: HW, title: 'Gate open', clientVisible: true, officerId: 'offHW' });
    await setDoc(doc(s, `${base}/${HW}/reports/hidden`), { siteId: HW, title: 'Internal note', clientVisible: false, officerId: 'offHW' });
    await setDoc(doc(s, `${base}/${GP}/reports/gp1`), { siteId: GP, title: 'GP report', clientVisible: true, officerId: 'offGP' });
    await setDoc(doc(s, `${base}/${HW}/tourRuns/run1`), { siteId: HW, officerId: 'offHW', status: 'in_progress', scannedIds: [] });
    await setDoc(doc(s, `${base}/${HW}/postOrders/po1`), { siteId: HW, title: 'Main gate', body: '1. Verify visitors', version: 3 });
    await setDoc(doc(s, `${base}/${HW}/alerts/a1`), { siteId: HW, officerId: 'offHW', status: 'open', kind: 'panic' });
    await setDoc(doc(s, `${base}/${HW}/passdowns/pd1`), { siteId: HW, fromId: 'supHW', toId: 'offHW', status: 'pending', items: [], notes: '' });
  });
});

/* ------------------------------------------------------------------ isolation */
describe('company and property isolation', () => {
  it('nobody signed out can read anything', async () => {
    await assertFails(getDoc(doc(anon(), `companies/${CID}`)));
    await assertFails(getDoc(doc(anon(), `${base}/${HW}/reports/visible`)));
  });
  it('another company can never read Apex data', async () => {
    await assertFails(getDoc(doc(db('otherCompany'), `companies/${CID}`)));
    await assertFails(getDoc(doc(db('otherCompany'), `${base}/${HW}`)));
    await assertFails(getDocs(collection(db('otherCompany'), `${base}/${HW}/reports`)));
  });
  it('a Horizons West officer cannot read Grand Palms', async () => {
    await assertFails(getDoc(doc(db('offHW'), `${base}/${GP}`)));
    await assertFails(getDoc(doc(db('offHW'), `${base}/${GP}/reports/gp1`)));
  });
  it('admins and account managers see every property', async () => {
    await assertSucceeds(getDoc(doc(db('admin'), `${base}/${GP}/reports/gp1`)));
    await assertSucceeds(getDoc(doc(db('manager'), `${base}/${HW}/reports/hidden`)));
  });
  it('nobody can touch _private (PIN hashes, employee index)', async () => {
    await assertFails(getDoc(doc(db('admin'), '_private/pins/byUser/apex_offHW')));
    await assertFails(setDoc(doc(db('admin'), '_private/pins/byUser/apex_offHW'), { pinHash: 'x' }));
  });
});

/* ---------------------------------------------------------------- client portal */
describe('client portal (Horizons West property manager)', () => {
  it('sees client-visible reports for their property', async () => {
    await assertSucceeds(getDoc(doc(db('clientHW'), `${base}/${HW}/reports/visible`)));
  });
  it('cannot open a report not marked client-visible', async () => {
    await assertFails(getDoc(doc(db('clientHW'), `${base}/${HW}/reports/hidden`)));
  });
  it('can list only with the client-visible filter', async () => {
    const reports = collection(db('clientHW'), `${base}/${HW}/reports`);
    await assertSucceeds(getDocs(query(reports, where('clientVisible', '==', true))));
    await assertFails(getDocs(reports));
  });
  it('never sees Grand Palms, even client-visible reports', async () => {
    await assertFails(getDoc(doc(db('clientHW'), `${base}/${GP}/reports/gp1`)));
  });
  it('sees checkpoints and patrols but not post orders or tours', async () => {
    await assertSucceeds(getDoc(doc(db('clientHW'), `${base}/${HW}/checkpoints/cp1`)));
    await assertSucceeds(getDoc(doc(db('clientHW'), `${base}/${HW}/tourRuns/run1`)));
    await assertFails(getDoc(doc(db('clientHW'), `${base}/${HW}/postOrders/po1`)));
  });
});

/* ------------------------------------------------------------------- patrols */
describe('fake scans are impossible', () => {
  it('an officer cannot write a scan directly', async () => {
    await assertFails(setDoc(doc(db('offHW'), `${base}/${HW}/scans/s1`), { siteId: HW, officerId: 'offHW', checkpointId: 'cp1' }));
  });
  it('an officer cannot mark checkpoints scanned on their own patrol', async () => {
    await assertFails(updateDoc(doc(db('offHW'), `${base}/${HW}/tourRuns/run1`), { scannedIds: ['cp1'] }));
  });
  it('an officer cannot change a checkpoint (e.g. swap its tag)', async () => {
    await assertFails(updateDoc(doc(db('offHW'), `${base}/${HW}/checkpoints/cp1`), { tagUid: '04FFFFFFFFFFFF' }));
  });
  it('a supervisor can switch a checkpoint to a secure tag', async () => {
    await assertSucceeds(updateDoc(doc(db('supHW'), `${base}/${HW}/checkpoints/cp1`), { tagType: 'sun', tagUid: '04DE5F1EACC040' }));
  });
  it('a supervisor can re-register a tag but not fake the last-scan fields', async () => {
    await assertSucceeds(updateDoc(doc(db('supHW'), `${base}/${HW}/checkpoints/cp1`), { tagUid: '04AAAAAAAAAAAA' }));
    await assertFails(updateDoc(doc(db('supHW'), `${base}/${HW}/checkpoints/cp1`), { lastScanAt: serverTimestamp() }));
  });
});

/* --------------------------------------------------------------------- inbox */
describe('inbox (offline-safe scans, reports, panic)', () => {
  const item = (over: Record<string, unknown> = {}) => ({
    kind: 'scan',
    uid: 'offHW',
    siteId: HW,
    status: 'pending',
    createdAt: serverTimestamp(),
    payload: { siteId: HW, tagUid: '04A1B2C3D4E580', deviceAt: Date.now() },
    ...over
  });

  it('an officer can drop a scan for their own property', async () => {
    await assertSucceeds(setDoc(doc(db('offHW'), `companies/${CID}/inbox/${clientId()}`), item()));
  });
  it('cannot send one as someone else', async () => {
    await assertFails(setDoc(doc(db('offHW'), `companies/${CID}/inbox/${clientId()}`), item({ uid: 'supHW' })));
  });
  it('cannot send one for another property', async () => {
    await assertFails(setDoc(doc(db('offHW'), `companies/${CID}/inbox/${clientId()}`), item({ siteId: GP, payload: { siteId: GP } })));
  });
  it('cannot pre-approve it or backdate it', async () => {
    await assertFails(setDoc(doc(db('offHW'), `companies/${CID}/inbox/${clientId()}`), item({ status: 'accepted' })));
    await assertFails(setDoc(doc(db('offHW'), `companies/${CID}/inbox/${clientId()}`), item({ createdAt: Timestamp.fromMillis(Date.now() - 3600_000) })));
  });
  it('cannot sneak in extra fields', async () => {
    await assertFails(setDoc(doc(db('offHW'), `companies/${CID}/inbox/${clientId()}`), item({ resultId: 'x' })));
  });
  it('cannot send the same item twice (id = clientId) or edit it', async () => {
    const ref = doc(db('offHW'), `companies/${CID}/inbox/${clientId(7)}`);
    await assertSucceeds(setDoc(ref, item()));
    await assertFails(setDoc(ref, item()));
    await assertFails(updateDoc(ref, { status: 'accepted' }));
  });
  it('clients cannot write to the inbox', async () => {
    await assertFails(setDoc(doc(db('clientHW'), `companies/${CID}/inbox/${clientId()}`), item({ uid: 'clientHW' })));
  });
  it('a deactivated officer is cut off right away', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `companies/${CID}/disabled/offHW`), { at: Timestamp.now() });
    });
    await assertFails(setDoc(doc(db('offHW'), `companies/${CID}/inbox/${clientId()}`), item()));
  });
  it('an officer can read their own inbox items, not other people\'s', async () => {
    const id = clientId(9);
    await setDoc(doc(db('offHW'), `companies/${CID}/inbox/${id}`), item());
    await assertSucceeds(getDoc(doc(db('offHW'), `companies/${CID}/inbox/${id}`)));
    await assertFails(getDoc(doc(db('offGP'), `companies/${CID}/inbox/${id}`)));
  });
});

/* ------------------------------------------------------------------- reports */
describe('reports are evidence', () => {
  it('nobody can edit or delete a report from the app', async () => {
    await assertFails(updateDoc(doc(db('offHW'), `${base}/${HW}/reports/visible`), { title: 'changed' }));
    await assertFails(updateDoc(doc(db('admin'), `${base}/${HW}/reports/visible`), { title: 'changed' }));
  });
});

/* -------------------------------------------------------------- post orders */
describe('post orders and messages', () => {
  it('officers acknowledge the current version only', async () => {
    const ack = doc(db('offHW'), `${base}/${HW}/postOrders/po1/acks/offHW`);
    await assertSucceeds(setDoc(ack, { version: 3, at: serverTimestamp(), name: 'Officer HW' }));
    await assertFails(setDoc(doc(db('offHW'), `${base}/${HW}/postOrders/po1/acks/offHW`), { version: 4, at: serverTimestamp(), name: 'Officer HW' }));
  });
  it('officers cannot acknowledge for someone else', async () => {
    await assertFails(setDoc(doc(db('offHW'), `${base}/${HW}/postOrders/po1/acks/supHW`), { version: 3, at: serverTimestamp(), name: 'X' }));
  });
  it('an edit must bump the version', async () => {
    const ref = doc(db('supHW'), `${base}/${HW}/postOrders/po1`);
    const edit = { siteId: HW, title: 'Main gate', body: '1. Verify every visitor', updatedAt: serverTimestamp(), updatedBy: 'supHW' };
    await assertFails(setDoc(ref, { ...edit, version: 3 }));
    await assertSucceeds(setDoc(ref, { ...edit, version: 4 }));
  });
  it('officers cannot post to the message board; supervisors can', async () => {
    const msg = { siteId: HW, title: 'Pool closes at 10 PM', body: 'Lock the pool gate.', priority: 'Important', createdAt: serverTimestamp() };
    await assertFails(addDoc(collection(db('offHW'), `${base}/${HW}/messages`), { ...msg, fromId: 'offHW' }));
    await assertSucceeds(addDoc(collection(db('supHW'), `${base}/${HW}/messages`), { ...msg, fromId: 'supHW' }));
  });
});

/* --------------------------------------------------------------- pass-downs */
describe('pass-downs', () => {
  it('only the receiving officer confirms, and only the confirm fields', async () => {
    const confirm = { status: 'confirmed', received: ['Radio'], missing: [], confirmNote: '', confirmedAt: serverTimestamp() };
    await assertFails(updateDoc(doc(db('offGP'), `${base}/${HW}/passdowns/pd1`), confirm));
    await assertFails(updateDoc(doc(db('offHW'), `${base}/${HW}/passdowns/pd1`), { ...confirm, notes: 'rewritten' }));
    await assertSucceeds(updateDoc(doc(db('offHW'), `${base}/${HW}/passdowns/pd1`), confirm));
  });
});

/* ------------------------------------------------------------- GPS tracking */
describe('GPS points', () => {
  const point = (over: Record<string, unknown> = {}) => ({
    siteId: HW,
    officerId: 'offHW',
    officerName: 'Officer HW',
    lat: 26.6406,
    lng: -80.2049,
    acc: 12,
    deviceAt: Timestamp.now(),
    serverAt: serverTimestamp(),
    event: 'track',
    expireAt: Timestamp.fromMillis(0), // replaced per test
    ...over
  });

  it('an officer can log a point with a 30-day auto-delete time', async () => {
    await assertSucceeds(addDoc(collection(db('offHW'), `${base}/${HW}/locations`), point({ expireAt: Timestamp.fromMillis(Date.now() + 30 * 86400_000) })));
  });
  it('cannot keep a point longer than 31 days', async () => {
    await assertFails(addDoc(collection(db('offHW'), `${base}/${HW}/locations`), point({ expireAt: Timestamp.fromMillis(Date.now() + 400 * 86400_000) })));
  });
  it('cannot be written for someone else or edited', async () => {
    await assertFails(addDoc(collection(db('offHW'), `${base}/${HW}/locations`), point({ officerId: 'offGP', expireAt: Timestamp.fromMillis(Date.now() + 30 * 86400_000) })));
  });
  it('supervisors can read the property\'s points; other officers cannot', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `${base}/${HW}/locations/l1`), { siteId: HW, officerId: 'offHW' });
    });
    await assertSucceeds(getDoc(doc(db('supHW'), `${base}/${HW}/locations/l1`)));
    await assertSucceeds(getDoc(doc(db('offHW'), `${base}/${HW}/locations/l1`)));
    await assertFails(getDoc(doc(db('clientHW'), `${base}/${HW}/locations/l1`)));
  });
});

/* ------------------------------------------------------------------- alerts */
describe('panic alerts', () => {
  it('cannot be closed from the app (only through functions)', async () => {
    await assertFails(updateDoc(doc(db('offHW'), `${base}/${HW}/alerts/a1`), { status: 'resolved' }));
    await assertFails(updateDoc(doc(db('supHW'), `${base}/${HW}/alerts/a1`), { status: 'resolved' }));
  });
  it('clients never see alerts', async () => {
    await assertFails(getDoc(doc(db('clientHW'), `${base}/${HW}/alerts/a1`)));
  });
});

/* -------------------------------------------------------------------- users */
describe('users', () => {
  it('nobody can promote themselves from the app', async () => {
    await assertFails(updateDoc(doc(db('offHW'), `companies/${CID}/users/offHW`), { role: 'admin' }));
    await assertFails(setDoc(doc(db('admin'), `companies/${CID}/users/new`), { role: 'admin' }));
  });
  it('officers read only their own profile', async () => {
    await assertSucceeds(getDoc(doc(db('offHW'), `companies/${CID}/users/offHW`)));
    await assertFails(getDocs(collection(db('offHW'), `companies/${CID}/users`)));
  });
});
