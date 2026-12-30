// Post orders, messages and contacts for a property, and who has acknowledged them.
import { MESSAGE_PRIORITIES, paths, POST_ORDER_CATEGORIES, type MessageDoc, type PostOrderAckDoc, type PostOrderDoc } from '@awd/shared';
import { addDoc, collection, deleteDoc, doc, limit, orderBy, serverTimestamp, setDoc } from 'firebase/firestore';
import { useState } from 'react';
import { Badge, Button, Empty, Field, Loading, Modal, PageTitle, Panel, Toggle, useToast } from '../../components/ui';
import { errorText } from '../../lib/api';
import { useQuery } from '../../lib/data';
import { db } from '../../lib/firebase';
import { fmtPhone, when } from '../../lib/format';
import { useWork } from '../../lib/session';

function Acks({ path, version }: { path: string; version: number }) {
  const acks = useQuery<PostOrderAckDoc>(`${path}/acks`, [limit(100)], `acks-${path}`);
  const current = acks.data.filter((a) => a.version === version);
  return <p className="text-xs text-silver-dim">{current.length ? `Acknowledged: ${current.map((a) => a.name).join(', ')}` : 'Nobody has acknowledged this version yet.'}</p>;
}

export function BoardAdmin() {
  const { cid, siteId, user, profile, site } = useWork();
  const toast = useToast();
  const base = siteId ? paths.site(cid, siteId) : null;
  const orders = useQuery<PostOrderDoc>(base && `${base}/postOrders`, [orderBy('order'), limit(100)], `po-adm-${siteId}`);
  const msgs = useQuery<MessageDoc>(base && `${base}/messages`, [orderBy('createdAt', 'desc'), limit(50)], `msg-adm-${siteId}`);
  const contacts = useQuery<{ name: string; phone: string; note: string; order: number }>(base && `${base}/contacts`, [orderBy('order'), limit(50)], `ct-adm-${siteId}`);
  const [po, setPo] = useState<(Partial<PostOrderDoc> & { id?: string }) | null>(null);
  const [msg, setMsg] = useState<(Partial<MessageDoc> & { id?: string }) | null>(null);
  const [ct, setCt] = useState<{ id?: string; name: string; phone: string; note: string; order: number } | null>(null);

  const run = async (fn: () => Promise<unknown>, ok: string, close: () => void) => {
    try {
      await fn();
      toast(ok, 'ok');
      close();
    } catch (e) {
      toast(errorText(e), 'bad');
    }
  };

  if (!siteId) return <Panel>Pick a property first.</Panel>;
  return (
    <div className="space-y-4">
      <PageTitle back="/manage">Post orders & messages</PageTitle>

      <Panel title="Post & escalation orders" action={<Button onClick={() => setPo({ category: 'Post Orders', order: orders.data.length })}>Add</Button>}>
        {orders.loading ? (
          <Loading />
        ) : orders.data.length ? (
          <ul className="space-y-3">
            {orders.data.map((o) => (
              <li key={o.id} className="rounded bg-ink-800 p-3">
                <button type="button" className="w-full text-left" onClick={() => setPo(o)}>
                  <p className="font-semibold">
                    {o.title} <Badge tone={o.category === 'Escalation' ? 'red' : 'gray'}>{o.category}</Badge> <span className="text-xs text-silver-dim">v{o.version}</span>
                  </p>
                </button>
                <Acks path={paths.siteDoc(cid, siteId, 'postOrders', o.id)} version={o.version} />
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No post orders.</Empty>
        )}
      </Panel>

      <Panel title="Messages" action={<Button onClick={() => setMsg({ priority: 'Normal', requireRead: false, pinned: false })}>Post</Button>}>
        {msgs.data.length ? (
          <ul className="space-y-2">
            {msgs.data.map((m) => (
              <li key={m.id} className="flex items-start justify-between gap-2 rounded bg-ink-800 p-3">
                <button type="button" className="text-left" onClick={() => setMsg(m)}>
                  <p className="font-semibold">{m.title}</p>
                  <p className="text-xs text-silver-dim">
                    {when(m.createdAt, site?.timeZone)} · {m.fromName}
                  </p>
                </button>
                <button type="button" className="text-sm text-apex-light" onClick={() => void run(() => deleteDoc(doc(db, `${base}/messages/${m.id}`)), 'Deleted', () => {})}>
                  Delete
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No messages.</Empty>
        )}
      </Panel>

      <Panel title="Emergency contacts" action={<Button onClick={() => setCt({ name: '', phone: '', note: '', order: contacts.data.length })}>Add</Button>}>
        {contacts.data.length ? (
          <ul className="space-y-2">
            {contacts.data.map((c) => (
              <li key={c.id} className="flex items-center justify-between rounded bg-ink-800 p-3">
                <button type="button" className="text-left" onClick={() => setCt(c)}>
                  <p className="font-semibold">{c.name}</p>
                  <p className="text-xs text-silver-dim">{fmtPhone(c.phone)}</p>
                </button>
                <button type="button" className="text-sm text-apex-light" onClick={() => void run(() => deleteDoc(doc(db, `${base}/contacts/${c.id}`)), 'Deleted', () => {})}>
                  Delete
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No contacts. 911 is always shown to officers.</Empty>
        )}
      </Panel>

      <Modal open={!!po} onClose={() => setPo(null)} title={po?.id ? 'Edit post order' : 'New post order'}>
        {po && (
          <div className="space-y-3">
            <Field label="Title">
              <input className="field" value={po.title ?? ''} onChange={(e) => setPo({ ...po, title: e.target.value })} />
            </Field>
            <Field label="Type">
              <select className="field" value={po.category} onChange={(e) => setPo({ ...po, category: e.target.value as PostOrderDoc['category'] })}>
                {POST_ORDER_CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            <Field label="Orders" hint="Officers must acknowledge again after every change">
              <textarea className="field min-h-40" value={po.body ?? ''} onChange={(e) => setPo({ ...po, body: e.target.value })} />
            </Field>
            <div className="flex gap-2">
              <Button
                className="flex-1"
                onClick={() =>
                  void run(
                    () =>
                      setDoc(doc(db, po.id ? `${base}/postOrders/${po.id}` : `${base}/postOrders/${crypto.randomUUID()}`), {
                        siteId,
                        title: (po.title ?? '').trim(),
                        body: (po.body ?? '').trim(),
                        category: po.category ?? 'Post Orders',
                        order: po.order ?? 0,
                        version: (po.version ?? 0) + 1,
                        updatedAt: serverTimestamp(),
                        updatedBy: user.uid,
                        updatedByName: profile?.name ?? ''
                      }),
                    'Saved',
                    () => setPo(null)
                  )
                }
              >
                Save
              </Button>
              {po.id && (
                <Button variant="danger" onClick={() => void run(() => deleteDoc(doc(db, `${base}/postOrders/${po.id}`)), 'Deleted', () => setPo(null))}>
                  Delete
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!msg} onClose={() => setMsg(null)} title={msg?.id ? 'Edit message' : 'New message'}>
        {msg && (
          <div className="space-y-3">
            <Field label="Title">
              <input className="field" value={msg.title ?? ''} onChange={(e) => setMsg({ ...msg, title: e.target.value })} />
            </Field>
            <Field label="Message">
              <textarea className="field min-h-32" value={msg.body ?? ''} onChange={(e) => setMsg({ ...msg, body: e.target.value })} />
            </Field>
            <Field label="Priority">
              <select className="field" value={msg.priority} onChange={(e) => setMsg({ ...msg, priority: e.target.value as MessageDoc['priority'] })}>
                {MESSAGE_PRIORITIES.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </Field>
            <Toggle label='Officers must tap "I&apos;ve read this"' checked={!!msg.requireRead} onChange={(v) => setMsg({ ...msg, requireRead: v })} />
            <Toggle label="Pin to the top" checked={!!msg.pinned} onChange={(v) => setMsg({ ...msg, pinned: v })} />
            <Button
              className="w-full"
              onClick={() =>
                void run(
                  () => {
                    const data = { siteId, title: (msg.title ?? '').trim(), body: (msg.body ?? '').trim(), priority: msg.priority ?? 'Normal', requireRead: !!msg.requireRead, pinned: !!msg.pinned, updatedAt: serverTimestamp() };
                    return msg.id
                      ? setDoc(doc(db, `${base}/messages/${msg.id}`), { ...data, fromId: msg.fromId, fromName: msg.fromName, createdAt: msg.createdAt })
                      : addDoc(collection(db, `${base}/messages`), { ...data, fromId: user.uid, fromName: profile?.name ?? '', createdAt: serverTimestamp() });
                  },
                  'Posted',
                  () => setMsg(null)
                )
              }
            >
              {msg.id ? 'Save' : 'Post'}
            </Button>
          </div>
        )}
      </Modal>

      <Modal open={!!ct} onClose={() => setCt(null)} title={ct?.id ? 'Edit contact' : 'New contact'}>
        {ct && (
          <div className="space-y-3">
            <Field label="Name">
              <input className="field" value={ct.name} onChange={(e) => setCt({ ...ct, name: e.target.value })} />
            </Field>
            <Field label="Phone">
              <input className="field" type="tel" value={ct.phone} onChange={(e) => setCt({ ...ct, phone: e.target.value })} />
            </Field>
            <Field label="Note">
              <input className="field" value={ct.note} onChange={(e) => setCt({ ...ct, note: e.target.value })} placeholder="e.g. Call first for any incident" />
            </Field>
            <Button
              className="w-full"
              onClick={() =>
                void run(
                  () => {
                    const data = { siteId, name: ct.name.trim(), phone: ct.phone.replace(/[^\d+]/g, ''), note: ct.note.trim(), order: ct.order };
                    return ct.id ? setDoc(doc(db, `${base}/contacts/${ct.id}`), data) : addDoc(collection(db, `${base}/contacts`), data);
                  },
                  'Saved',
                  () => setCt(null)
                )
              }
            >
              Save
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
}
