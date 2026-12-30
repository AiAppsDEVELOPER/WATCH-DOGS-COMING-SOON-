// Activity: patrol history, scans, and a map of GPS footprints for a chosen day.
import { paths, type LocationDoc, type ScanDoc, type TourRunDoc } from '@awd/shared';
import { limit, orderBy, Timestamp, where } from 'firebase/firestore';
import { useMemo, useState } from 'react';
import { MapView, type MapPoint } from '../../components/MapView';
import { Badge, Empty, Field, Loading, PageTitle, Panel } from '../../components/ui';
import { useQuery } from '../../lib/data';
import { when } from '../../lib/format';
import { useWork } from '../../lib/session';

const dayRange = (iso: string) => {
  const start = new Date(`${iso}T00:00:00`);
  return [Timestamp.fromDate(start), Timestamp.fromDate(new Date(start.getTime() + 86_400_000))] as const;
};

export function Activity() {
  const { cid, siteId, site } = useWork();
  const [day, setDay] = useState(() => new Date().toLocaleDateString('en-CA'));
  const [from, to] = dayRange(day);
  const base = siteId ? paths.site(cid, siteId) : null;
  const k = `${siteId}-${day}`;
  const runs = useQuery<TourRunDoc>(base && `${base}/tourRuns`, [where('startedAt', '>=', from), where('startedAt', '<', to), orderBy('startedAt', 'desc'), limit(200)], `runs-${k}`);
  const scans = useQuery<ScanDoc>(base && `${base}/scans`, [where('serverAt', '>=', from), where('serverAt', '<', to), orderBy('serverAt', 'desc'), limit(500)], `scans-${k}`);
  const locs = useQuery<LocationDoc>(base && `${base}/locations`, [where('serverAt', '>=', from), where('serverAt', '<', to), orderBy('serverAt', 'asc'), limit(1000)], `locs-${k}`);

  const points = useMemo<MapPoint[]>(
    () => [
      ...locs.data.map((l) => ({ lat: l.lat, lng: l.lng, kind: 'track' as const, label: `${l.officerName} · ${when(l.serverAt, site?.timeZone)}${l.onProperty === false ? ' · OFF PROPERTY' : ''}` })),
      ...scans.data.filter((s) => s.lat != null && s.lng != null).map((s) => ({ lat: s.lat!, lng: s.lng!, kind: 'scan' as const, label: `${s.checkpointName} · ${s.officerName} · ${when(s.serverAt, site?.timeZone)}` }))
    ],
    [locs.data, scans.data, site?.timeZone]
  );

  if (!siteId) return <Panel>Pick a property first.</Panel>;
  return (
    <div className="space-y-4">
      <PageTitle back="/manage">Activity</PageTitle>
      <Field label="Day">
        <input className="field max-w-48" type="date" value={day} onChange={(e) => setDay(e.target.value)} />
      </Field>
      <Panel title="Map">
        {locs.loading || scans.loading ? <Loading /> : <MapView points={points} fence={site?.geofence} />}
        <p className="mt-2 text-xs text-silver-dim">Grey: GPS footprints · Green: checkpoint scans · Red ring: property boundary</p>
      </Panel>
      <Panel title={`Patrols (${runs.data.length})`}>
        {runs.data.length ? (
          <ul className="divide-y divide-ink-700">
            {runs.data.map((r) => (
              <li key={r.id} className="py-2.5 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span>
                    <b>{r.tourName}</b> · {r.officerName} · {when(r.startedAt, site?.timeZone)}
                  </span>
                  <Badge tone={r.status === 'completed' ? 'green' : r.status === 'in_progress' ? 'blue' : r.status === 'cancelled' ? 'gray' : 'red'}>{r.status.replace('_', ' ')}</Badge>
                </div>
                {r.missed?.length > 0 && <p className="text-xs text-apex-light">Missed: {r.missed.join(', ')}</p>}
                {r.note && <p className="text-xs text-silver-dim">Note: {r.note}</p>}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No patrols this day.</Empty>
        )}
      </Panel>
      <Panel title={`Scans (${scans.data.length})`}>
        {scans.data.length ? (
          <ul className="divide-y divide-ink-700 text-sm">
            {scans.data.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2 py-2">
                <span>
                  {when(s.serverAt, site?.timeZone)} · <b>{s.checkpointName}</b> · {s.officerName}
                </span>
                <span className="flex gap-1">
                  {s.verify?.method === 'sun' && <Badge tone="green">Secure</Badge>}
                  {s.lateSync && <Badge tone="amber">Synced late</Badge>}
                  {s.onProperty === false && <Badge tone="red">Off property</Badge>}
                  {s.photoPath && <Badge>Photo</Badge>}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No scans this day.</Empty>
        )}
      </Panel>
    </div>
  );
}
