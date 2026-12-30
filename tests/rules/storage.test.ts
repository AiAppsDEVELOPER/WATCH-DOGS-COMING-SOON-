// Apex Watch Dogs v2 — Storage rules tests (photos and signatures).

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment
} from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';
import { deleteObject, getBytes, ref, uploadBytes } from 'firebase/storage';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const CID = 'apex';
const HW = 'horizons-west';
const GP = 'grand-palms';
const site = (sid: string) => `companies/${CID}/sites/${sid}`;

let env: RulesTestEnvironment;

const claims = {
  admin: { cid: CID, role: 'admin', sites: [], cv: 1 },
  supHW: { cid: CID, role: 'supervisor', sites: [HW], cv: 1 },
  offHW: { cid: CID, role: 'officer', sites: [HW], cv: 1 },
  offGP: { cid: CID, role: 'officer', sites: [GP], cv: 1 },
  clientHW: { cid: CID, role: 'client', sites: [HW], cv: 1 }
} as const;
type Who = keyof typeof claims;

const storage = (who: Who) => env.authenticatedContext(who, claims[who]).storage();
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const meta = (uid: string, contentType = 'image/jpeg') => ({ contentType, customMetadata: { uploadedBy: uid } });

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-awd',
    firestore: { rules: readFileSync('../../firebase/firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
    storage: { rules: readFileSync('../../firebase/storage.rules', 'utf8'), host: '127.0.0.1', port: 9199 }
  });
});
afterAll(async () => env?.cleanup());

beforeEach(async () => {
  await env.clearStorage();
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const fs = ctx.firestore();
    await setDoc(doc(fs, `${site(HW)}/reports/visible`), { siteId: HW, clientVisible: true });
    await setDoc(doc(fs, `${site(HW)}/reports/hidden`), { siteId: HW, clientVisible: false });
    const st = ctx.storage();
    await uploadBytes(ref(st, `${site(HW)}/reports/visible/p1.jpg`), jpeg, meta('offHW'));
    await uploadBytes(ref(st, `${site(HW)}/reports/hidden/p1.jpg`), jpeg, meta('offHW'));
  });
});

describe('report photos', () => {
  it('an officer can upload a photo for their property', async () => {
    await assertSucceeds(uploadBytes(ref(storage('offHW'), `${site(HW)}/reports/rep_new/p1.jpg`), jpeg, meta('offHW')));
  });
  it('cannot upload for another property', async () => {
    await assertFails(uploadBytes(ref(storage('offGP'), `${site(HW)}/reports/rep_new/p1.jpg`), jpeg, meta('offGP')));
  });
  it('cannot upload something that is not a photo', async () => {
    await assertFails(uploadBytes(ref(storage('offHW'), `${site(HW)}/reports/rep_new/x.pdf`), jpeg, meta('offHW', 'application/pdf')));
  });
  it('cannot upload over 4 MB', async () => {
    const big = new Uint8Array(4 * 1024 * 1024 + 1);
    await assertFails(uploadBytes(ref(storage('offHW'), `${site(HW)}/reports/rep_new/big.jpg`), big, meta('offHW')));
  });
  it('must be tagged with the uploader', async () => {
    await assertFails(uploadBytes(ref(storage('offHW'), `${site(HW)}/reports/rep_new/p2.jpg`), jpeg, meta('supHW')));
  });
  it('evidence cannot be replaced or deleted, even by an admin from the app', async () => {
    await assertFails(uploadBytes(ref(storage('offHW'), `${site(HW)}/reports/visible/p1.jpg`), jpeg, meta('offHW')));
    await assertFails(deleteObject(ref(storage('admin'), `${site(HW)}/reports/visible/p1.jpg`)));
  });
  it('the client sees photos of client-visible reports only', async () => {
    await assertSucceeds(getBytes(ref(storage('clientHW'), `${site(HW)}/reports/visible/p1.jpg`)));
    await assertFails(getBytes(ref(storage('clientHW'), `${site(HW)}/reports/hidden/p1.jpg`)));
  });
  it('clients cannot upload', async () => {
    await assertFails(uploadBytes(ref(storage('clientHW'), `${site(HW)}/reports/rep_new/p1.jpg`), jpeg, meta('clientHW')));
  });
});

describe('scan photos and exports', () => {
  it('officers can add a scan photo for their property', async () => {
    await assertSucceeds(uploadBytes(ref(storage('offHW'), `${site(HW)}/scans/scan_abc/p.jpg`), jpeg, meta('offHW')));
  });
  it('PDF exports are never readable directly', async () => {
    await assertFails(getBytes(ref(storage('admin'), `${site(HW)}/exports/visible.pdf`)));
  });
  it('anything outside the known folders is blocked', async () => {
    await assertFails(uploadBytes(ref(storage('admin'), 'random/file.jpg'), jpeg, meta('admin')));
  });
});
