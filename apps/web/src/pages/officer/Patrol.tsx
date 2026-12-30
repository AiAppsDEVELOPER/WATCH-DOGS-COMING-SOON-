// Patrols: pick a tour, start it, scan its checkpoints by tapping the phone on each tag, finish.
// Scans go through the inbox (work with no signal); the server decides if each scan counts.
import { INBOX_REJECT_REASONS, LIMITS, paths, storagePaths, type CheckpointDoc, type InboxDoc, type TourDoc, type TourRunDoc } from '@awd/shared';
import { limit, orderBy, where } from 'firebase/firestore';
import { useEffect, useRef, useState } from 'react';
import { Badge, Button, Empty, Loading, Modal, PageTitle, Panel, cx, useConfirm, useToast } from '../../components/ui';
import { call, errorText } from '../../lib/api';
import { useDoc, useQuery } from '../../lib/data';
import { buzz, getFix } from '../../lib/device';
import { when } from '../../lib/format';
import { clientId } from '../../lib/ids';
import { sendToInbox } from '../../lib/inbox';
import { nfcHelpText, nfcSupport, scanOnce } from '../../lib/nfc';
import { queuePhoto, shrinkImage } from '../../lib/photos';
import { useWork } from '../../lib/session';

function ScanResult({ cid, id }: { cid: string; id: string }) {
  const item = useDoc<InboxDoc>(paths.inboxItem(cid, id));
  const d = item.data;
  if (!d || d.status === 'pending') return <Badge tone="gray">{navigator.onLine ? 'Checking…' : 'Saved — sends with signal'}</Badge>;
  if (d.status === 'accepted') return <Badge tone="green">{d.flags?.includes('duplicate') ? 'Already counted' : 'Counted ✓'}</Badge>;
  return <Badge tone="red">{d.reason ? INBOX_REJECT_REASONS[d.reason] : 'Not counted'}</Badge>;
}

export function Patrol() {
  const { cid, siteId, user } = useWork();
  const toast = useToast();
  const confirm = useConfirm();
  const base = siteId ? paths.site(cid, siteId) : null;
  const tours = useQuery<TourDoc>(base && `${base}/tours`, [where('active', '==', true), orderBy('name')], `tours-${siteId}`);
  const cps = useQuery<CheckpointDoc>(base && `${base}/checkpoints`, [where('active', '==', true), orderBy('name')], `cps-${siteId}`);
  const runQ = useQuery<TourRunDoc>(base && `${base}/tourRuns`, [where('officerId', '==', user.uid), where('status', '==', 'in_progress'), limit(1)], `run-${siteId}-${user.uid}`);
  const run = runQ.data[0];
  const [scanning, setScanning] = useState(false);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState('');
  const [recent, setRecent] = useState<{ id: string; at: number; label: string }[]>([]);
  const [photoFor, setPhotoFor] = useState<string | null>(null);
  const cancelRef = useRef<() => void>(() => {});
  const cpName = (id: string) => cps.data.find((c) => c.id === id)?.name ?? 'Checkpoint';

  useEffect(() => () => cancelRef.current(), []);

  async function start(tourId: string) {
    setBusy(tourId);
    try {
      await call('startRun', { siteId: siteId!, tourId, clientId: clientId('run') });
      toast('Patrol started', 'ok');
    } catch (e) {
      toast(errorText(e), 'bad');
    } finally {
      setBusy('');
    }
  }

  async function scan() {
    if (nfcSupport() === 'none') return toast(nfcHelpText(), 'bad');
    setScanning(true);
    setStatus(nfcHelpText());
    const s = scanOnce(setStatus);
    cancelRef.current = s.cancel;
    try {
      const tag = await s.promise;
      await buzz();
      const gps = await getFix(4000);
      const cp = cps.data.find((c) => c.tagUid === tag.tagUid);
      const { id } = sendToInbox(cid, user.uid, 'scan', siteId!, {
        ...(run ? { runId: run.id } : {}),
        ...(tag.sun ? { sun: tag.sun } : { tagUid: tag.tagUid }),
        deviceAt: Date.now(),
        offline: !navigator.onLine,
        ...(gps ? { gps } : {})
      });
      setRecent((r) => [{ id, at: Date.now(), label: cp?.name ?? (tag.sun ? 'Secure tag' : `Tag ${tag.tagUid.slice(-6)}`) }, ...r].slice(0, 10));
      if (cp?.requirePhoto) setPhotoFor(id);
      if (cp?.instructions) toast(cp.instructions, 'info');
    } catch (e) {
      const msg = (e as Error).message;
      if (msg !== 'Scan cancelled') toast(msg, 'bad');
    } finally {
      setScanning(false);
      setStatus('');
    }
  }

  async function addScanPhoto(scanId: string, file: File) {
    try {
      const blob = await shrinkImage(file);
      const path = storagePaths.scanPhoto(cid, siteId!, scanId, `p_${Date.now()}.jpg`);
      await queuePhoto(path, blob);
      sendToInbox(cid, user.uid, 'scanPhoto', siteId!, { scanClientId: scanId, photoPath: path });
      toast('Photo saved', 'ok');
    } catch (e) {
      toast((e as Error).message, 'bad');
    }
    setPhotoFor(null);
  }

  async function finish() {
    if (!run) return;
    const left = run.total - run.scannedCount;
    if (left > 0 && !(await confirm.ask('Finish patrol?', `${left} checkpoint(s) not scanned yet. They'll be marked missed.`))) return;
    setBusy('finish');
    try {
      const r = await call('finishRun', { siteId: siteId!, runId: run.id });
      toast(r.status === 'completed' ? 'Patrol complete ✓' : `Patrol finished — missed: ${r.missed.join(', ')}`, r.status === 'completed' ? 'ok' : 'bad');
    } catch (e) {
      toast(errorText(e), 'bad');
    } finally {
      setBusy('');
    }
  }

  async function cancel() {
    if (!run) return;
    const reason = await confirm.ask('Cancel patrol?', 'Your supervisor will see the reason.', { reason: true });
    if (!reason) return;
    try {
      await call('cancelRun', { siteId: siteId!, runId: run.id, reason });
      toast('Patrol cancelled');
    } catch (e) {
      toast(errorText(e), 'bad');
    }
  }

  if (!siteId) return <Panel>No property assigned.</Panel>;
  if (tours.loading || runQ.loading) return <Loading />;

  return (
    <div className="space-y-4">
      <PageTitle sub={nfcHelpText()}>Patrol</PageTitle>

      <button
        type="button"
        onClick={() => (scanning ? cancelRef.current() : void scan())}
        className={cx('relative mx-auto flex h-44 w-44 flex-col items-center justify-center rounded-full border-4 font-hud text-xl font-bold uppercase tracking-widest transition', scanning ? 'border-apex bg-apex/20' : 'border-ink-600 bg-ink-900 active:scale-95')}
      >
        {scanning && <span className="pulse-ring absolute inset-0 rounded-full border-4 border-apex" />}
        <span className="text-4xl">◎</span>
        {scanning ? 'Cancel' : 'Scan'}
      </button>
      {status && <p className="text-center text-sm text-silver-dim">{status}</p>}

      {run ? (
        <Panel
          title={`Patrol · ${run.tourName}`}
          action={
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => void cancel()}>
                Cancel
              </Button>
              <Button busy={busy === 'finish'} onClick={() => void finish()}>
                Finish
              </Button>
            </div>
          }
        >
          <ol className="space-y-1.5">
            {run.checkpointIds.map((id, i) => {
              const done = run.scannedIds.includes(id);
              const next = run.ordered && !done && run.checkpointIds.find((x) => !run.scannedIds.includes(x)) === id;
              return (
                <li key={id} className={cx('flex items-center justify-between rounded px-3 py-2', done ? 'bg-ok/10' : next ? 'bg-apex/10' : 'bg-ink-800')}>
                  <span>
                    <span className="mr-2 text-silver-dim">{i + 1}.</span>
                    {cpName(id)}
                  </span>
                  {done ? <Badge tone="green">Done</Badge> : next ? <Badge tone="red">Next</Badge> : <Badge>Waiting</Badge>}
                </li>
              );
            })}
          </ol>
          <p className="mt-2 text-xs text-silver-dim">Finish by {when(run.dueAt)}</p>
        </Panel>
      ) : (
        <Panel title="Start a patrol">
          {tours.data.length ? (
            <ul className="space-y-2">
              {tours.data.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 rounded bg-ink-800 px-3 py-2.5">
                  <div>
                    <p className="font-semibold">{t.name}</p>
                    <p className="text-xs text-silver-dim">
                      {t.checkpointIds.length} checkpoints{t.everyMin ? ` · every ${t.everyMin / 60 >= 1 ? `${t.everyMin / 60} h` : `${t.everyMin} min`}` : ''}
                      {t.ordered ? ' · in order' : ''}
                    </p>
                  </div>
                  <Button busy={busy === t.id} onClick={() => void start(t.id)}>
                    Start
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No tours set up yet. You can still scan checkpoints.</Empty>
          )}
          {!navigator.onLine && <p className="mt-2 text-xs text-warn">Starting a patrol needs signal. Scans still save and send later.</p>}
        </Panel>
      )}

      {recent.length > 0 && (
        <Panel title="Your scans">
          <ul className="space-y-1.5">
            {recent.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2 text-sm">
                <span className="truncate">{r.label}</span>
                <ScanResult cid={cid} id={r.id} />
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Modal open={!!photoFor} onClose={() => setPhotoFor(null)} title="Photo required">
        <p className="mb-4 text-sm">This checkpoint needs a photo.</p>
        <label className="btn-primary w-full cursor-pointer">
          Take photo
          <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => e.target.files?.[0] && photoFor && void addScanPhoto(photoFor, e.target.files[0])} />
        </label>
      </Modal>
      {confirm.node}
      <p className="text-center text-[11px] text-silver-dim">Double taps within {LIMITS.doubleTapSeconds} s count once.</p>
    </div>
  );
}
