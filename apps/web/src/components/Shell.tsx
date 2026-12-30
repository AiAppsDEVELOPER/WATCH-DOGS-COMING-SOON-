// Header (logo, property, signal/sync status) and bottom navigation; starts GPS tracking and push for staff.
import { paths, type SiteDoc } from '@awd/shared';
import { doc, getDoc, orderBy, where } from 'firebase/firestore';
import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useOnline, useQuery } from '../lib/data';
import { db } from '../lib/firebase';
import { setupPush } from '../lib/device';
import { flushPhotos, pendingPhotoCount } from '../lib/photos';
import { isCompanyWide, isManager, isStaff, useWork } from '../lib/session';
import { stopTracking, syncTracking } from '../lib/tracking';
import { cx } from './ui';

function SitePicker() {
  const { cid, claims, siteId, setSiteId } = useWork();
  const wide = isCompanyWide(claims.role);
  const all = useQuery<SiteDoc>(wide ? paths.sites(cid) : null, [where('active', '==', true), orderBy('name')], `sites-${cid}`);
  const ids = wide ? all.data.map((s) => s.id) : claims.sites;
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    if (wide) {
      setNames(Object.fromEntries(all.data.map((s) => [s.id, s.name])));
      return;
    }
    // supervisors: look up the names of their own properties
    let live = true;
    void Promise.all(claims.sites.map((id) => getDoc(doc(db, paths.site(cid, id))).then((d) => [id, String(d.get('name') ?? id)] as const).catch(() => [id, id] as const))).then(
      (pairs) => live && setNames(Object.fromEntries(pairs))
    );
    return () => {
      live = false;
    };
  }, [wide, all.data, cid, claims.sites]);
  if (ids.length <= 1 && !wide) return null;
  return (
    <select aria-label="Property" className="max-w-[46vw] truncate rounded border border-ink-600 bg-ink-900 px-2 py-1 text-sm" value={siteId ?? ''} onChange={(e) => setSiteId(e.target.value)}>
      {!siteId && <option value="">Pick a property…</option>}
      {ids.map((id) => (
        <option key={id} value={id}>
          {names[id] ?? id}
        </option>
      ))}
    </select>
  );
}

function SyncDot() {
  const online = useOnline();
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    const tick = () => void pendingPhotoCount().then(setWaiting);
    tick();
    const t = setInterval(tick, 5000);
    return () => clearInterval(t);
  }, []);
  return (
    <button type="button" onClick={() => void flushPhotos()} className="flex items-center gap-1.5 text-xs text-silver-dim" title={online ? 'Online' : 'No signal — everything is saved and will send later'}>
      <span className={cx('h-2.5 w-2.5 rounded-full', online ? 'bg-ok' : 'bg-warn')} />
      {online ? (waiting ? `${waiting} photo${waiting > 1 ? 's' : ''} sending` : 'Online') : 'Offline'}
    </button>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { cid, claims, user, profile, site, siteId } = useWork();
  const nav = useNavigate();
  const staff = isStaff(claims.role);
  const manager = isManager(claims.role);

  useEffect(() => {
    if (staff && profile) syncTracking(cid, site, user.uid, profile.name, true);
    return () => stopTracking();
  }, [staff, cid, site, user.uid, profile]);

  useEffect(() => {
    if (staff || manager)
      void setupPush((d) => {
        if (d.type === 'alert') nav('/manage/alerts');
        if (d.type === 'report' && d.siteId && d.reportId) nav(`/manage/reports/${d.reportId}`);
      });
  }, [staff, manager, nav]);

  const links: { to: string; label: string; icon: string }[] =
    claims.role === 'client'
      ? [{ to: '/portal', label: 'Portal', icon: '▦' }]
      : [
          ...(staff ? [{ to: '/', label: 'Home', icon: '⌂' }, { to: '/patrol', label: 'Patrol', icon: '◎' }, { to: '/reports', label: 'Reports', icon: '✎' }] : []),
          ...(manager ? [{ to: '/manage', label: 'Manage', icon: '▤' }] : []),
          { to: '/settings', label: 'Settings', icon: '⚙' }
        ];

  return (
    <div className="flex min-h-full flex-col">
      <header className="safe-top sticky top-0 z-40 border-b border-ink-700 bg-ink-950/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <img src="/logo.png" alt="Apex" className="h-8 w-8 object-contain" />
            <div className="min-w-0">
              <div className="font-hud text-[10px] font-semibold uppercase tracking-[0.25em] text-silver-dim">Watch Dogs</div>
              <div className="truncate font-hud text-sm font-bold uppercase tracking-wide">{site?.name ?? (siteId ? '…' : 'No property')}</div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <SitePicker />
            <SyncDot />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-28 pt-4">{children}</main>
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-ink-700 bg-ink-950/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl justify-around">
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.to === '/' || l.to === '/portal'} className={({ isActive }) => cx('flex flex-1 flex-col items-center gap-0.5 py-2.5 font-hud text-[11px] font-semibold uppercase tracking-wider', isActive ? 'text-apex-light' : 'text-silver-dim')}>
              <span className="text-lg leading-none">{l.icon}</span>
              {l.label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
