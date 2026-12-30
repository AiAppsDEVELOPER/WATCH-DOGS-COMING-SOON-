// Pass-down: the outgoing officer hands over equipment and notes; the incoming officer confirms or disputes.
import { DEFAULT_PASSDOWN_ITEMS, paths, type PassdownDoc, type SiteDoc } from '@awd/shared';
import { addDoc, collection, doc, limit, orderBy, serverTimestamp, updateDoc, where } from 'firebase/firestore';
import { useMemo, useState } from 'react';
import { Badge, Button, Empty, Field, Loading, PageTitle, Panel, Toggle, useToast } from '../../components/ui';
import { errorText } from '../../lib/api';
import { useDoc, useQuery } from '../../lib/data';
import { db } from '../../lib/firebase';
import { when } from '../../lib/format';
import { useWork } from '../../lib/session';

function Incoming({ pd }: { pd: PassdownDoc & { id: string } }) {
  const { cid, siteId } = useWork();
  const toast = useToast();
  const [got, setGot] = useState<Record<string, boolean>>(() => Object.fromEntries(pd.items.map((i) => [i.name, i.handed])));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (status: 'confirmed' | 'disputed') => {
    setBusy(true);
    try {
      await updateDoc(doc(db, paths.siteDoc(cid, siteId!, 'passdowns', pd.id)), {
        status,
        received: pd.items.filter((i) => got[i.name]).map((i) => i.name),
        missing: pd.items.filter((i) => !got[i.name]).map((i) => i.name),
        confirmNote: note.trim(),
        confirmedAt: serverTimestamp()
      });
      toast(status === 'confirmed' ? 'Pass-down confirmed ✓' : 'Problem reported to your supervisor', status === 'confirmed' ? 'ok' : 'bad');
    } catch (e) {
      toast(errorText(e), 'bad');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title={`From ${pd.fromName} · ${when(pd.at)}`}>
      {pd.notes && <p className="mb-3 whitespace-pre-wrap rounded bg-ink-800 p-3 text-sm">{pd.notes}</p>}
      <p className="hud-label mb-1">Check what you received</p>
      {pd.items.map((i) => (
        <Toggle key={i.name} label={i.name} checked={!!got[i.name]} onChange={(v) => setGot((x) => ({ ...x, [i.name]: v }))} />
      ))}
      <Field label="Note (optional)">
        <input className="field" value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button variant="danger" busy={busy} onClick={() => void save('disputed')}>
          Something's wrong
        </Button>
        <Button busy={busy} onClick={() => void save('confirmed')}>
          Confirm
        </Button>
      </div>
    </Panel>
  );
}

export function Passdown() {
  const { cid, siteId, user, profile } = useWork();
  const toast = useToast();
  const site = useDoc<SiteDoc>(siteId ? paths.site(cid, siteId) : null);
  const col = siteId ? paths.siteSub(cid, siteId, 'passdowns') : null;
  const incoming = useQuery<PassdownDoc>(col, [where('toId', '==', user.uid), orderBy('at', 'desc'), limit(5)], `pd-in-${siteId}`);
  const outgoing = useQuery<PassdownDoc>(col, [where('fromId', '==', user.uid), orderBy('at', 'desc'), limit(5)], `pd-out-${siteId}`);
  const items = site.data?.passdownItems?.length ? site.data.passdownItems : [...DEFAULT_PASSDOWN_ITEMS];
  const team = useMemo(() => (site.data?.team ?? []).filter((m) => m.uid !== user.uid), [site.data, user.uid]);
  const [to, setTo] = useState('');
  const [handed, setHanded] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async () => {
    const person = team.find((m) => m.uid === to);
    if (!person) return toast('Pick who you are handing over to.', 'bad');
    setBusy(true);
    try {
      await addDoc(collection(db, col!), {
        siteId,
        fromId: user.uid,
        fromName: profile?.name ?? 'Officer',
        toId: person.uid,
        toName: person.name,
        items: items.map((name) => ({ name, handed: !!handed[name] })),
        notes: notes.trim(),
        at: serverTimestamp(),
        status: 'pending'
      });
      setNotes('');
      setHanded({});
      toast(`Sent to ${person.name}`, 'ok');
    } catch (e) {
      toast(errorText(e), 'bad');
    } finally {
      setBusy(false);
    }
  };

  if (!siteId) return <Panel>No property assigned.</Panel>;
  const pending = incoming.data.filter((p) => p.status === 'pending');

  return (
    <div className="space-y-4">
      <PageTitle back="/">Pass-down</PageTitle>
      {pending.map((p) => (
        <Incoming key={p.id} pd={p} />
      ))}
      <Panel title="Hand over to the next officer">
        <div className="space-y-3">
          <Field label="Next officer">
            <select className="field" value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">Choose…</option>
              {team.map((m) => (
                <option key={m.uid} value={m.uid}>
                  {m.name}
                </option>
              ))}
            </select>
          </Field>
          <div>
            <p className="hud-label mb-1">Items handed over</p>
            {items.map((name) => (
              <Toggle key={name} label={name} checked={!!handed[name]} onChange={(v) => setHanded((x) => ({ ...x, [name]: v }))} />
            ))}
          </div>
          <Field label="Notes for the next shift">
            <textarea className="field min-h-24" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
          </Field>
          <Button className="w-full" busy={busy} onClick={() => void send()}>
            Send pass-down
          </Button>
        </div>
      </Panel>
      <Panel title="Your recent pass-downs">
        {outgoing.loading ? (
          <Loading />
        ) : outgoing.data.length ? (
          <ul className="space-y-2 text-sm">
            {outgoing.data.map((p) => (
              <li key={p.id} className="flex items-center justify-between">
                <span>
                  To {p.toName} · {when(p.at)}
                </span>
                <Badge tone={p.status === 'confirmed' ? 'green' : p.status === 'disputed' ? 'red' : 'gray'}>{p.status}</Badge>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>None yet.</Empty>
        )}
      </Panel>
    </div>
  );
}
