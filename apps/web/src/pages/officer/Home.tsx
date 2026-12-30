// Officer home: patrol status, quick tiles, unread messages, post orders to acknowledge.
import { paths, type MessageDoc, type PostOrderDoc, type TourRunDoc } from '@awd/shared';
import { limit, orderBy, where } from 'firebase/firestore';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Panel, Tile, useToast } from '../../components/ui';
import { useQuery } from '../../lib/data';
import { toggleTorch } from '../../lib/device';
import { useWork } from '../../lib/session';
import { useWatch } from '../../lib/watch';

export function OfficerHome() {
  const { cid, siteId, profile, user } = useWork();
  const toast = useToast();
  const [light, setLight] = useState(false);
  const watch = useWatch();
  const base = siteId ? paths.site(cid, siteId) : null;
  const run = useQuery<TourRunDoc>(base && `${base}/tourRuns`, [where('officerId', '==', user.uid), where('status', '==', 'in_progress'), limit(1)], `run-${siteId}-${user.uid}`);
  const msgs = useQuery<MessageDoc>(base && `${base}/messages`, [orderBy('createdAt', 'desc'), limit(20)], `msgs-${siteId}`);
  const orders = useQuery<PostOrderDoc>(base && `${base}/postOrders`, [orderBy('order'), limit(50)], `po-${siteId}`);
  const active = run.data[0];

  const flashlight = async () => {
    const on = await toggleTorch();
    if (on === null) toast("This phone/browser can't control the flashlight. It works in the app and in Chrome on Android.", 'bad');
    else setLight(on);
  };

  if (!siteId) return <Panel>You're not assigned to a property yet. Ask your supervisor.</Panel>;

  return (
    <div className="space-y-4">
      <div>
        <p className="hud-label">On duty</p>
        <h1 className="hud-title text-2xl">{profile?.name ?? '…'}</h1>
      </div>

      <Link to="/patrol" className="hud-panel block p-4">
        <p className="hud-label">Patrol</p>
        {active ? (
          <div className="mt-1 flex items-center justify-between">
            <div>
              <p className="font-hud text-lg font-bold">{active.tourName}</p>
              <p className="text-sm text-silver-dim">
                {active.scannedCount} of {active.total} checkpoints
              </p>
            </div>
            <div className="h-2 w-28 overflow-hidden rounded bg-ink-700">
              <div className="h-full bg-apex" style={{ width: `${(active.scannedCount / Math.max(1, active.total)) * 100}%` }} />
            </div>
          </div>
        ) : (
          <p className="mt-1 font-hud text-lg font-bold text-silver">No patrol running — tap to start one</p>
        )}
      </Link>

      <div className="grid grid-cols-3 gap-3">
        <Tile to="/patrol" icon="◎" label="Scan" />
        <Tile to="/reports/new" icon="✎" label="New report" />
        <Tile to="/panic" icon="⚠" label="Panic" tone="red" />
        <Tile to="/board" icon="☰" label="Messages" count={msgs.data.filter((m) => m.requireRead).length || undefined} />
        <Tile to="/board?tab=orders" icon="§" label="Post orders" count={orders.data.length || undefined} />
        <Tile to="/board?tab=contacts" icon="☎" label="Contacts" />
        <Tile to="/team" icon="👥" label="Team" />
        <Tile to="/passdown" icon="⇄" label="Pass-down" />
        <Tile to="/watch" icon="◷" label={watch.on ? 'Watch on' : 'Watch mode'} tone={watch.on ? 'on' : undefined} />
        <Tile onClick={() => void flashlight()} icon="🔦" label={light ? 'Light on' : 'Flashlight'} tone={light ? 'on' : undefined} />
        <Tile to="/reports" icon="▤" label="My reports" />
        <Tile to="/settings" icon="⚙" label="Settings" />
      </div>

      {msgs.data[0] && (
        <Panel title="Latest message" action={<Link to="/board" className="hud-label hover:text-white">All ›</Link>}>
          <p className="font-semibold">{msgs.data[0].title}</p>
          <p className="line-clamp-3 text-sm text-slate-300">{msgs.data[0].body}</p>
        </Panel>
      )}
    </div>
  );
}
