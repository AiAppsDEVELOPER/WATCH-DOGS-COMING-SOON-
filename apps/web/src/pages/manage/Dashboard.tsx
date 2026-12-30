// Supervisor/admin dashboard: open alerts first, then active patrols, recent reports, and links to setup.
import { paths, type AlertDoc, type ReportDoc, type TourRunDoc } from '@awd/shared';
import { limit, orderBy, where } from 'firebase/firestore';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Empty, Loading, PageTitle, Panel, Tile, useToast } from '../../components/ui';
import { call, errorText } from '../../lib/api';
import { useQuery } from '../../lib/data';
import { ago, when } from '../../lib/format';
import { isCompanyWide, useWork } from '../../lib/session';

const KIND: Record<string, string> = { panic: 'PANIC', watch_mode: 'Watch Mode', off_property: 'Off property', missed_tour: 'Missed tour' };

export function AlertList({ max = 50, openOnly = true }: { max?: number; openOnly?: boolean }) {
  const { cid, siteId, site } = useWork();
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const list = useQuery<AlertDoc>(
    siteId ? paths.siteSub(cid, siteId, 'alerts') : null,
    openOnly ? [where('status', 'in', ['open', 'acknowledged']), orderBy('serverAt', 'desc'), limit(max)] : [orderBy('serverAt', 'desc'), limit(max)],
    `alerts-${siteId}-${openOnly}`
  );
  const act = async (a: AlertDoc & { id: string }, status: 'acknowledged' | 'resolved') => {
    setBusy(a.id + status);
    try {
      await call('resolveAlert', { siteId: siteId!, alertId: a.id, status, note: '' });
    } catch (e) {
      toast(errorText(e), 'bad');
    } finally {
      setBusy('');
    }
  };
  if (list.loading) return <Loading />;
  if (!list.data.length) return <Empty>{openOnly ? 'No open alerts.' : 'No alerts yet.'}</Empty>;
  return (
    <ul className="space-y-2">
      {list.data.map((a) => (
        <li key={a.id} className={`rounded-md border p-3 ${a.status === 'open' && a.kind === 'panic' ? 'border-apex bg-apex/15' : 'border-ink-700 bg-ink-800'}`}>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={a.kind === 'panic' || a.kind === 'watch_mode' ? 'red' : 'amber'}>{KIND[a.kind] ?? a.kind}</Badge>
            <Badge tone={a.status === 'open' ? 'red' : a.status === 'resolved' ? 'green' : 'gray'}>{a.status}</Badge>
            <span className="ml-auto text-xs text-silver-dim">{when(a.serverAt, site?.timeZone)}</span>
          </div>
          <p className="mt-1.5 font-semibold">{a.officerName || a.tourName || 'Property'}</p>
          {a.note && <p className="text-sm text-slate-300">{a.note}</p>}
          {a.lat != null && a.lng != null && (
            <a className="text-sm text-sky-300 underline" href={`https://maps.google.com/?q=${a.lat},${a.lng}`} target="_blank" rel="noreferrer">
              Open location in Maps
            </a>
          )}
          {a.resolvedBy && <p className="text-xs text-silver-dim">Resolved by {a.resolvedBy}{a.resolveNote ? `: ${a.resolveNote}` : ''}</p>}
          {(a.status === 'open' || a.status === 'acknowledged') && (
            <div className="mt-2 flex gap-2">
              {a.status === 'open' && (
                <Button variant="ghost" busy={busy === a.id + 'acknowledged'} onClick={() => void act(a, 'acknowledged')}>
                  On it
                </Button>
              )}
              <Button busy={busy === a.id + 'resolved'} onClick={() => void act(a, 'resolved')}>
                Resolved
              </Button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

export function Dashboard() {
  const { cid, siteId, site, claims } = useWork();
  const base = siteId ? paths.site(cid, siteId) : null;
  const runs = useQuery<TourRunDoc>(base && `${base}/tourRuns`, [where('status', '==', 'in_progress'), orderBy('startedAt', 'desc'), limit(20)], `active-runs-${siteId}`);
  const reports = useQuery<ReportDoc>(base && `${base}/reports`, [orderBy('serverAt', 'desc'), limit(8)], `recent-reports-${siteId}`);
  const wide = isCompanyWide(claims.role);

  if (!siteId) return <Panel>{wide ? 'Pick a property at the top, or add one under Properties.' : 'No property assigned.'}<div className="mt-3"><Link className="btn-primary" to="/manage/properties">Properties</Link></div></Panel>;

  return (
    <div className="space-y-4">
      <PageTitle sub={site?.address}>{site?.name ?? 'Dashboard'}</PageTitle>
      <Panel title="Open alerts" action={<Link to="/manage/alerts" className="hud-label hover:text-white">History ›</Link>}>
        <AlertList max={10} />
      </Panel>
      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="Patrols in progress" action={<Link to="/manage/activity" className="hud-label hover:text-white">Activity ›</Link>}>
          {runs.loading ? (
            <Loading />
          ) : runs.data.length ? (
            <ul className="space-y-2">
              {runs.data.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 text-sm">
                  <span>
                    <b>{r.officerName}</b> · {r.tourName}
                  </span>
                  <span className="text-silver-dim">
                    {r.scannedCount}/{r.total} · {ago(r.startedAt)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Nobody is on a patrol right now.</Empty>
          )}
        </Panel>
        <Panel title="Latest reports" action={<Link to="/manage/reports" className="hud-label hover:text-white">All ›</Link>}>
          {reports.loading ? (
            <Loading />
          ) : reports.data.length ? (
            <ul className="space-y-2">
              {reports.data.map((r) => (
                <li key={r.id}>
                  <Link to={`/manage/reports/${r.id}`} className="flex items-center justify-between gap-2 text-sm hover:text-white">
                    <span className="truncate">
                      <b>{r.type}</b> · {r.title}
                    </span>
                    <Badge tone={r.priority === 'High' || r.priority === 'Critical' ? 'red' : r.status === 'submitted' ? 'blue' : 'gray'}>{r.status === 'submitted' ? 'New' : r.priority}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No reports yet.</Empty>
          )}
        </Panel>
      </div>
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
        <Tile to="/manage/checkpoints" icon="◉" label="Checkpoints" />
        <Tile to="/manage/tours" icon="↻" label="Tours" />
        <Tile to="/manage/board" icon="☰" label="Post & messages" />
        <Tile to="/manage/users" icon="👥" label="People" />
        <Tile to="/manage/templates" icon="▤" label="Report forms" />
        <Tile to="/manage/properties" icon="⌂" label="Properties" />
      </div>
    </div>
  );
}

export function AlertsPage() {
  return (
    <div className="space-y-4">
      <PageTitle back="/manage">Alerts</PageTitle>
      <Panel title="Open">
        <AlertList />
      </Panel>
      <Panel title="All alerts">
        <AlertList openOnly={false} max={100} />
      </Panel>
    </div>
  );
}
