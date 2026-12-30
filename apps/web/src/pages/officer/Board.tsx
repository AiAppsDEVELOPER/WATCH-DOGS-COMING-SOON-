// Message board, post & escalation orders (with "I've read this"), emergency contacts, team.
import { paths, type ContactInput, type MessageDoc, type PostOrderAckDoc, type PostOrderDoc, type SiteDoc } from '@awd/shared';
import { doc, limit, orderBy, serverTimestamp, setDoc } from 'firebase/firestore';
import { useSearchParams } from 'react-router-dom';
import { Badge, Button, Empty, Loading, PageTitle, Panel, cx, useToast } from '../../components/ui';
import { errorText } from '../../lib/api';
import { useDoc, useQuery } from '../../lib/data';
import { db } from '../../lib/firebase';
import { fmtPhone, telHref, when } from '../../lib/format';
import { isStaff, useWork } from '../../lib/session';

const TABS = [
  ['messages', 'Messages'],
  ['orders', 'Post orders'],
  ['contacts', 'Contacts']
] as const;

function Messages() {
  const { cid, siteId, user, profile, site } = useWork();
  const toast = useToast();
  const list = useQuery<MessageDoc>(paths.siteSub(cid, siteId!, 'messages'), [orderBy('createdAt', 'desc'), limit(50)], `msgs-${siteId}`);
  const markRead = async (id: string) => {
    try {
      await setDoc(doc(db, `${paths.siteDoc(cid, siteId!, 'messages', id)}/reads/${user.uid}`), { at: serverTimestamp(), name: profile?.name ?? 'Officer' });
      toast('Marked as read', 'ok');
    } catch (e) {
      toast(errorText(e), 'bad');
    }
  };
  if (list.loading) return <Loading />;
  if (!list.data.length) return <Empty>No messages.</Empty>;
  const sorted = [...list.data].sort((a, b) => Number(b.pinned) - Number(a.pinned));
  return (
    <ul className="space-y-3">
      {sorted.map((m) => (
        <li key={m.id} className="hud-panel p-4">
          <div className="mb-1 flex items-center gap-2">
            {m.pinned && <Badge tone="blue">Pinned</Badge>}
            {m.priority !== 'Normal' && <Badge tone={m.priority === 'Urgent' ? 'red' : 'amber'}>{m.priority}</Badge>}
            <span className="ml-auto text-xs text-silver-dim">{when(m.createdAt, site?.timeZone)}</span>
          </div>
          <p className="font-semibold">{m.title}</p>
          <p className="mt-1 whitespace-pre-wrap text-sm text-slate-300">{m.body}</p>
          <div className="mt-2 flex items-center justify-between">
            <span className="text-xs text-silver-dim">— {m.fromName}</span>
            {m.requireRead && <ReadButton path={`${paths.siteDoc(cid, siteId!, 'messages', m.id)}/reads/${user.uid}`} onRead={() => void markRead(m.id)} />}
          </div>
        </li>
      ))}
    </ul>
  );
}

function ReadButton({ path, onRead }: { path: string; onRead: () => void }) {
  const r = useDoc(path);
  if (r.loading) return null;
  return r.data ? <Badge tone="green">Read ✓</Badge> : <Button onClick={onRead}>I've read this</Button>;
}

function Orders() {
  const { cid, siteId, user, profile, claims } = useWork();
  const toast = useToast();
  const list = useQuery<PostOrderDoc>(paths.siteSub(cid, siteId!, 'postOrders'), [orderBy('order'), limit(100)], `po-${siteId}`);
  const ack = async (o: PostOrderDoc & { id: string }) => {
    try {
      await setDoc(doc(db, `${paths.siteDoc(cid, siteId!, 'postOrders', o.id)}/acks/${user.uid}`), { version: o.version, at: serverTimestamp(), name: profile?.name ?? 'Officer' });
      toast('Acknowledged', 'ok');
    } catch (e) {
      toast(errorText(e), 'bad');
    }
  };
  if (list.loading) return <Loading />;
  if (!list.data.length) return <Empty>No post orders yet.</Empty>;
  return (
    <ul className="space-y-3">
      {list.data.map((o) => (
        <li key={o.id} className={cx('hud-panel p-4', o.category === 'Escalation' && 'border-apex/50')}>
          <div className="mb-1 flex items-center gap-2">
            <Badge tone={o.category === 'Escalation' ? 'red' : 'gray'}>{o.category}</Badge>
            <span className="ml-auto text-xs text-silver-dim">v{o.version}</span>
          </div>
          <p className="font-semibold">{o.title}</p>
          <p className="mt-1 whitespace-pre-wrap text-sm text-slate-300">{o.body}</p>
          {isStaff(claims.role) && <AckButton path={`${paths.siteDoc(cid, siteId!, 'postOrders', o.id)}/acks/${user.uid}`} version={o.version} onAck={() => void ack(o)} />}
        </li>
      ))}
    </ul>
  );
}

function AckButton({ path, version, onAck }: { path: string; version: number; onAck: () => void }) {
  const r = useDoc<PostOrderAckDoc>(path);
  if (r.loading) return null;
  const current = r.data?.version === version;
  return (
    <div className="mt-3 flex justify-end">
      {current ? <Badge tone="green">Acknowledged ✓</Badge> : <Button onClick={onAck}>{r.data ? 'Updated — acknowledge again' : 'I understand these orders'}</Button>}
    </div>
  );
}

function Contacts() {
  const { cid, siteId } = useWork();
  const list = useQuery<ContactInput>(paths.siteSub(cid, siteId!, 'contacts'), [orderBy('order'), limit(50)], `contacts-${siteId}`);
  if (list.loading) return <Loading />;
  return (
    <ul className="space-y-2">
      <li>
        <a href="tel:911" className="hud-panel flex items-center justify-between border-apex/60 bg-apex/10 p-4">
          <span className="font-hud text-lg font-bold">911 — Emergency</span>
          <span className="btn-danger">Call</span>
        </a>
      </li>
      {list.data.map((c) => (
        <li key={c.id}>
          <a href={telHref(c.phone)} className="hud-panel flex items-center justify-between gap-3 p-4">
            <div>
              <p className="font-semibold">{c.name}</p>
              <p className="text-sm text-silver-dim">
                {fmtPhone(c.phone)}
                {c.note ? ` · ${c.note}` : ''}
              </p>
            </div>
            <span className="btn-ghost">Call</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export function Board() {
  const [params, setParams] = useSearchParams();
  const { siteId } = useWork();
  const tab = params.get('tab') ?? 'messages';
  if (!siteId) return <Panel>No property selected.</Panel>;
  return (
    <div className="space-y-4">
      <PageTitle back="/">Post</PageTitle>
      <div className="grid grid-cols-3 gap-1 rounded-md bg-ink-900 p-1">
        {TABS.map(([k, label]) => (
          <button key={k} type="button" onClick={() => setParams({ tab: k })} className={cx('rounded py-2 font-hud text-xs font-semibold uppercase tracking-wider', tab === k ? 'bg-apex text-white' : 'text-silver-dim')}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'orders' ? <Orders /> : tab === 'contacts' ? <Contacts /> : <Messages />}
    </div>
  );
}

export function Team() {
  const { cid, siteId } = useWork();
  const site = useDoc<SiteDoc>(siteId ? paths.site(cid, siteId) : null);
  return (
    <div className="space-y-4">
      <PageTitle back="/">Team</PageTitle>
      <Panel>
        {site.loading ? (
          <Loading />
        ) : site.data?.team?.length ? (
          <ul className="divide-y divide-ink-700">
            {site.data.team.map((m) => (
              <li key={m.uid} className="flex items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-semibold">{m.name}</p>
                  <p className="text-xs uppercase tracking-wider text-silver-dim">{m.role}</p>
                </div>
                {m.phone && (
                  <a href={telHref(m.phone)} className="btn-ghost">
                    Call
                  </a>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No team members listed.</Empty>
        )}
      </Panel>
    </div>
  );
}
