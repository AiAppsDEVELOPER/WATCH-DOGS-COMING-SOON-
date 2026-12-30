// Nightly at 3 AM Eastern: back up the database and delete checkpoint-scan photos older than 90 days.
// (Report photos are evidence and are kept. GPS points delete themselves through Firestore TTL.)
import { LIMITS } from '@awd/shared';
import { v1 } from '@google-cloud/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { bucket, REGION } from '../lib/admin.js';
import { BACKUP_BUCKET } from '../lib/env.js';

export const nightly = onSchedule(
  { schedule: '0 3 * * *', timeZone: 'America/New_York', region: REGION, timeoutSeconds: 540 },
  async () => {
    await backup().catch((e) => console.error('backup failed', e));
    await cleanScanPhotos().catch((e) => console.error('photo cleanup failed', e));
  }
);

async function backup() {
  const target = BACKUP_BUCKET.value();
  if (!target) return;
  const client = new v1.FirestoreAdminClient();
  const projectId = process.env.GCLOUD_PROJECT ?? process.env.GCP_PROJECT ?? '';
  const day = new Date().toISOString().slice(0, 10);
  await client.exportDocuments({
    name: client.databasePath(projectId, '(default)'),
    outputUriPrefix: `${target.replace(/\/$/, '')}/${day}`,
    collectionIds: []
  });
}

async function cleanScanPhotos() {
  const cutoff = Date.now() - LIMITS.checkpointPhotoKeepDays * 86_400_000;
  let pageToken: string | undefined;
  do {
    const [files, next] = await bucket().getFiles({ prefix: 'companies/', autoPaginate: false, maxResults: 1000, pageToken });
    for (const f of files) {
      if (!/\/sites\/[^/]+\/scans\//.test(f.name)) continue;
      const created = Date.parse(String(f.metadata.timeCreated ?? ''));
      if (created && created < cutoff) await f.delete().catch(() => {});
    }
    pageToken = (next as { pageToken?: string } | undefined)?.pageToken;
  } while (pageToken);
}
