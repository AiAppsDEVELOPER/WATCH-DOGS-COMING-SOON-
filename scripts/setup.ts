// One-time setup for Apex Watch Dogs v2: creates the company, its sign-in code, the first admin,
// and the 8 starter report forms. Safe to run again (it skips what already exists).
//
// Run from GitHub Actions ("Setup" workflow) or locally:
//   GOOGLE_APPLICATION_CREDENTIALS=service-account.json ADMIN_EMAIL=you@example.com npm run setup -w scripts
import { buildClaims, paths, STARTER_TEMPLATES } from '@awd/shared';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const env = (k: string, d?: string) => {
  const v = process.env[k]?.trim() || d;
  if (!v) throw new Error(`Missing setting ${k}`);
  return v;
};

const CID = env('COMPANY_ID', 'apex');
const NAME = env('COMPANY_NAME', 'Apex Secured Solutions');
const CODE = env('COMPANY_CODE', 'APEX').toUpperCase();
const TZ = env('TIME_ZONE', 'America/New_York');
const ADMIN_EMAIL = env('ADMIN_EMAIL').toLowerCase();
const ADMIN_NAME = env('ADMIN_NAME', 'Eddy Alvarado');
const APP_URL = env('APP_URL', 'https://apexwatchdogs.netlify.app');

initializeApp({ projectId: process.env.FIREBASE_PROJECT_ID || process.env.GCLOUD_PROJECT });
const db = getFirestore();
const auth = getAuth();

async function main() {
  console.log(`Setting up company "${NAME}" (${CID}), sign-in code ${CODE}`);

  // company + sign-in code
  const companyRef = db.doc(paths.company(CID));
  if (!(await companyRef.get()).exists) {
    await companyRef.set({
      name: NAME,
      code: CODE,
      timeZone: TZ,
      brand: { primary: '#C8102E', accent: '#C0C0C0' },
      plan: 'internal',
      active: true,
      createdAt: FieldValue.serverTimestamp()
    });
    console.log('✔ company created');
  } else console.log('• company already exists');
  const codeRef = db.doc(paths.companyCode(CODE));
  const codeSnap = await codeRef.get();
  if (codeSnap.exists && codeSnap.get('cid') !== CID) throw new Error(`Company code ${CODE} is already used by another company.`);
  await codeRef.set({ cid: CID });

  // first admin
  let uid: string;
  let isNew = false;
  try {
    uid = (await auth.getUserByEmail(ADMIN_EMAIL)).uid;
    console.log('• admin login already exists (keeping its password)');
  } catch {
    uid = (await auth.createUser({ email: ADMIN_EMAIL, displayName: ADMIN_NAME })).uid;
    isNew = true;
    console.log('✔ admin login created');
  }
  const userRef = db.doc(paths.user(CID, uid));
  const existing = (await userRef.get()).data();
  const cv = (existing?.cv as number | undefined) ?? 1;
  await userRef.set(
    {
      name: existing?.name ?? ADMIN_NAME,
      role: 'admin',
      siteIds: [],
      active: true,
      loginType: 'email',
      email: ADMIN_EMAIL,
      cv,
      updatedAt: FieldValue.serverTimestamp(),
      ...(existing ? {} : { createdAt: FieldValue.serverTimestamp() })
    },
    { merge: true }
  );
  await auth.setCustomUserClaims(uid, { ...buildClaims({ cid: CID, role: 'admin', siteIds: [], cv }) });
  console.log(`✔ ${ADMIN_EMAIL} is an admin of ${CID}`);
  if (isNew) {
    const link = await auth.generatePasswordResetLink(ADMIN_EMAIL, { url: APP_URL });
    console.log('\n  Set your password with this one-time link (it expires in about an hour):\n  ' + link + '\n');
  }

  // starter report forms
  const tpls = db.collection(paths.reportTemplates(CID));
  const have = new Set((await tpls.get()).docs.map((d) => String(d.get('name'))));
  let added = 0;
  for (const { key, ...t } of STARTER_TEMPLATES) {
    if (have.has(t.name)) continue;
    const ref = tpls.doc(key);
    const now = FieldValue.serverTimestamp();
    await ref.set({ ...t, version: 1, createdAt: now, updatedAt: now, updatedBy: 'Setup' });
    await db.doc(paths.reportTemplateVersion(CID, ref.id, 1)).set({ ...t, version: 1, publishedAt: now, publishedBy: 'Setup' });
    added++;
  }
  console.log(added ? `✔ ${added} starter report forms added` : '• report forms already there');
  console.log('\nDone. Sign in at ' + APP_URL + ' with the Email tab.');
}

main().catch((e) => {
  console.error('✘ Setup failed:', e.message ?? e);
  process.exit(1);
});
