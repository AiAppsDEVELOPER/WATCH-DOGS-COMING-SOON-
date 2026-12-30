// Client portal for property managers: their property only, client-visible reports only.
import { paths, type CheckpointDoc, type ReportDoc, type TourRunDoc } from '@awd/shared';
import { limit, orderBy, where } from 'firebase/firestore';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ReportView } from '../../components/ReportView';
import { Badge, Button, Empty, Loading, PageTitle, Panel, cx, useToast } from '../../components/ui';
import { call, errorText } from '../../lib/api';
import { useDoc, useQuery } from '../../lib/data';
import { ago, downloadBase64, when } from '../../lib/format';
import { useWork } from '../../lib/session';

interface ShiftSummary {
  shiftId: string;
  startAt: { toMillis(): number };
  endAt: { toMillis(): number };
  officers: string[];
  patrols: { total: number; completed: number; incomplete: number };
  scans: number;
  checkpointsNotScanned: string[];
}

export function Portal() {
  const { cid, siteId, site } = useWork();
  const [tab, setTab] = useState<'reports' | 'checkpoints' | 'patrols' | 'shifts'>('reports');
  const base = siteId ? paths.site(cid, siteId) : null;
  const reports = useQuery<ReportDoc>(base && `${base}/reports`, [where('clientVisible', '==', true), orderBy('serverAt', 'desc'), limit(50)], `cl-rep-${siteId}`);
  const cps = useQuery<CheckpointDoc>(base && `${base}/checkpoints`, [where('active', '==', true), orderBy('name')], `cl-cp-${siteId}`);
  const runs = useQuery<TourRunDoc>(base && `${base}/tourRuns`, [orderBy('startedAt', 'desc'), limit(50)], `cl-runs-${siteId}`);
  const shifts = useQuery<ShiftSummary>(base && `${base}/shiftSummaries`, [orderBy('startAt', 'desc'), limit(30)], `cl-shift-${siteId}`);
  const tz = site?.timeZone;

  if (!siteId) return <Panel>Your account isn't linked to a property yet. Contact Apex Secured Solutions.</Panel>;
  const tabs = [
    ['reports', 'Reports'],
    ['checkpoints', 'Checkpoints'],
    ['patrols', 'Patrols'],
    ['shifts', 'Shifts']
  ] as const;

  return (
    <div className="space-y-4">
      <PageTitle sub="Security activity at your property">{site?.name ?? 'Your property'}</PageTitle>
      <div className="grid grid-cols-4 gap-1 rounded-md bg-ink-900 p-1">
        {tabs.map(([k, label]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={cx('rounded py-2 font-hud text-[11px] font-semibold uppercase tracking-wider', tab === k ? 'bg-apex text-white' : 'text-silver-dim')}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'reports' && (
        <Panel>
          {reports.loading ? (
            <Loading />
          ) : reports.data.length ? (
            <ul className="divide-y divide-ink-700">
              {reports.data.map((r) => (
                <li key={r.id}>
                  <Link to={`/portal/reports/${r.id}`} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{r.title}</p>
                      <p className="text-xs text-silver-dim">
                        {r.type} · {when(r.serverAt, tz)}
                      </p>
                    </div>
                    <Badge tone={r.priority === 'High' || r.priority === 'Critical' ? 'red' : 'gray'}>{r.priority}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No reports yet.</Empty>
          )}
        </Panel>
      )}

      {tab === 'checkpoints' && (
        <Panel title="Last scanned">
          {cps.data.length ? (
            <ul className="divide-y divide-ink-700">
              {cps.data.map((c) => {
                const stale = !c.lastScanAt || Date.now() - c.lastScanAt.toMillis() > 6 * 3600_000;
                return (
                  <li key={c.id} className="flex items-center justify-between py-2.5 text-sm">
                    <span>{c.name}</span>
                    <Badge tone={stale ? 'amber' : 'green'}>{c.lastScanAt ? ago(c.lastScanAt) : 'Never'}</Badge>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty>No checkpoints.</Empty>
          )}
        </Panel>
      )}

      {tab === 'patrols' && (
        <Panel>
          {runs.data.length ? (
            <ul className="divide-y divide-ink-700">
              {runs.data.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                  <span>
                    {when(r.startedAt, tz)} · <b>{r.tourName}</b>
                  </span>
                  <Badge tone={r.status === 'completed' ? 'green' : r.status === 'in_progress' ? 'blue' : 'amber'}>
                    {r.status === 'in_progress' ? 'In progress' : `${r.scannedCount}/${r.total}`}
                  </Badge>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No patrols yet.</Empty>
          )}
        </Panel>
      )}

      {tab === 'shifts' && (
        <Panel>
          {shifts.data.length ? (
            <ul className="space-y-3">
              {shifts.data.map((s) => (
                <li key={s.id} className="rounded bg-ink-800 p-3 text-sm">
                  <p className="font-semibold">
                    {when(s.startAt.toMillis(), tz)} – {when(s.endAt.toMillis(), tz)}
                  </p>
                  <p className="text-silver-dim">Officers: {s.officers.join(', ') || '—'}</p>
                  <p>
                    Patrols {s.patrols.completed}/{s.patrols.total} complete · {s.scans} scans
                  </p>
                  {s.checkpointsNotScanned.length > 0 && <p className="text-warn">Not scanned: {s.checkpointsNotScanned.join(', ')}</p>}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Shift summaries appear after each shift ends.</Empty>
          )}
        </Panel>
      )}
    </div>
  );
}

export function PortalReport() {
  const { id } = useParams();
  const { cid, siteId, site } = useWork();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const r = useDoc<ReportDoc>(siteId && id ? paths.siteDoc(cid, siteId, 'reports', id) : null);
  if (r.loading) return <Loading />;
  if (!r.data) return <Panel>Report not found.</Panel>;
  const pdf = async () => {
    setBusy(true);
    try {
      const f = await call('exportReportPdf', { siteId: siteId!, reportId: r.data!.id });
      downloadBase64(f.base64, f.fileName);
    } catch (e) {
      toast(errorText(e), 'bad');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      <PageTitle back="/portal" action={<Button variant="ghost" busy={busy} onClick={() => void pdf()}>PDF</Button>}>
        {r.data.title}
      </PageTitle>
      <Panel>
        <ReportView report={r.data} tz={site?.timeZone} />
      </Panel>
    </div>
  );
}
