// Property settings, checkpoints (register by tapping the tag) and tours.
import { paths, zSiteInput, type CheckpointDoc, type SiteDoc, type SiteInput, type TourDoc } from '@awd/shared';
import { addDoc, collection, doc, orderBy, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore';
import { useEffect, useState } from 'react';
import { Badge, Button, Empty, Field, Loading, Modal, PageTitle, Panel, Toggle, useToast } from '../../components/ui';
import { call, errorText } from '../../lib/api';
import { useQuery } from '../../lib/data';
import { getFix } from '../../lib/device';
import { db } from '../../lib/firebase';
import { ago } from '../../lib/format';
import { nfcHelpText, nfcSupport, scanOnce } from '../../lib/nfc';
import { isCompanyWide, useWork } from '../../lib/session';

/* -------------------------------------------------------------- properties */
function PropertyForm({ id, initial, onDone }: { id?: string; initial?: Partial<SiteDoc>; onDone: () => void }) {
  const { cid } = useWork();
  const toast = useToast();
  const [f, setF] = useState<SiteInput>(() => zSiteInput.parse({ name: initial?.name ?? 'New property', ...initial }));
  const [emails, setEmails] = useState((initial?.email?.to ?? []).join(', '));
  const [items, setItems] = useState((f.passdownItems ?? []).join('\n'));
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof SiteInput>(k: K, v: SiteInput[K]) => setF((x) => ({ ...x, [k]: v }));
  const fence = f.geofence?.type === 'circle' ? f.geofence : null;

  const useHere = async () => {
    const fix = await getFix(10_000);
    if (!fix) return toast('Turn on location and try again.', 'bad');
    set('geofence', { type: 'circle', lat: fix.lat, lng: fix.lng, radiusM: fence?.radiusM ?? 250 });
    toast(`Center set (±${fix.acc} m)`, 'ok');
  };

  const save = async () => {
    const parsed = zSiteInput.safeParse({
      ...f,
      email: { ...f.email, to: emails.split(/[,\s]+/).filter(Boolean) },
      passdownItems: items.split('\n').map((s) => s.trim()).filter(Boolean)
    });
    if (!parsed.success) return toast(`${parsed.error.issues[0]?.path.join('.')}: ${parsed.error.issues[0]?.message}`, 'bad');
    setBusy(true);
    try {
      const data = { ...parsed.data, updatedAt: serverTimestamp() };
      if (id) await updateDoc(doc(db, paths.site(cid, id)), data);
      else await addDoc(collection(db, paths.sites(cid)), { ...data, createdAt: serverTimestamp() });
      toast('Property saved', 'ok');
      onDone();
    } catch (e) {
      toast(errorText(e), 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Field label="Name">
        <input className="field" value={f.name} onChange={(e) => set('name', e.target.value)} />
      </Field>
      <Field label="Address">
        <input className="field" value={f.address} onChange={(e) => set('address', e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Shifts">
          <select className="field" value={f.shiftPattern} onChange={(e) => set('shiftPattern', e.target.value as SiteInput['shiftPattern'])}>
            <option value="3x8">3 × 8 hours</option>
            <option value="2x12">2 × 12 hours</option>
            <option value="1x24">1 × 24 hours</option>
          </select>
        </Field>
        <Field label="First shift starts">
          <select className="field" value={f.shiftStartHour} onChange={(e) => set('shiftStartHour', Number(e.target.value))}>
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, '0')}:00
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Panel title="Property boundary (GPS)">
        {fence ? (
          <p className="mb-2 text-sm">
            Center {fence.lat.toFixed(5)}, {fence.lng.toFixed(5)}
          </p>
        ) : (
          <p className="mb-2 text-sm text-silver-dim">Not set. Stand in the middle of the property and tap the button.</p>
        )}
        <div className="flex flex-wrap items-end gap-2">
          <Button variant="ghost" onClick={() => void useHere()}>
            Use my location
          </Button>
          {fence && (
            <Field label="Radius (meters)">
              <input className="field w-28" type="number" min={25} max={10000} value={fence.radiusM} onChange={(e) => set('geofence', { ...fence, radiusM: Number(e.target.value) })} />
            </Field>
          )}
        </div>
        <Toggle label="Scans must be on the property (GPS required)" checked={f.requireGpsOnScan} onChange={(v) => set('requireGpsOnScan', v)} />
        <Toggle label="Track officers' GPS while on duty" checked={f.tracking.on} onChange={(v) => set('tracking', { ...f.tracking, on: v })} />
        {f.tracking.on && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Point every (min)">
              <input className="field" type="number" min={1} max={30} value={f.tracking.everyMin} onChange={(e) => set('tracking', { ...f.tracking, everyMin: Number(e.target.value) })} />
            </Field>
            <Field label="Alert after off property (min)">
              <input className="field" type="number" min={1} max={120} value={f.tracking.offAlertMin} onChange={(e) => set('tracking', { ...f.tracking, offAlertMin: Number(e.target.value) })} />
            </Field>
          </div>
        )}
      </Panel>
      <Panel title="Emails to the property manager">
        <Field label="Send to" hint="Separate addresses with commas">
          <input className="field" value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="manager@property.com" />
        </Field>
        <Toggle label="Also email this property's client-portal users" checked={f.email.includeClients} onChange={(v) => set('email', { ...f.email, includeClients: v })} />
        <Toggle label="Incident and high-priority reports" checked={f.email.incidents} onChange={(v) => set('email', { ...f.email, incidents: v })} />
        <Toggle label="Every report" checked={f.email.allReports} onChange={(v) => set('email', { ...f.email, allReports: v })} />
        <Toggle label="Shift summary at the end of each shift" checked={f.email.shiftSummary} onChange={(v) => set('email', { ...f.email, shiftSummary: v })} />
      </Panel>
      <Field label="Pass-down items" hint="One per line">
        <textarea className="field min-h-28" value={items} onChange={(e) => setItems(e.target.value)} />
      </Field>
      <Toggle label="Property active" checked={f.active} onChange={(v) => set('active', v)} />
      <Button className="w-full" busy={busy} onClick={() => void save()}>
        Save property
      </Button>
    </div>
  );
}

export function Properties() {
  const { cid, claims, siteId, site, setSiteId } = useWork();
  const wide = isCompanyWide(claims.role);
  const sites = useQuery<SiteDoc>(wide ? paths.sites(cid) : null, [orderBy('name')], `allsites-${cid}`);
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-4">
      <PageTitle back="/manage" action={wide && <Button onClick={() => setAdding(true)}>Add property</Button>}>
        Properties
      </PageTitle>
      {wide && (
        <Panel title="All properties">
          {sites.loading ? (
            <Loading />
          ) : (
            <ul className="divide-y divide-ink-700">
              {sites.data.map((s) => (
                <li key={s.id} className="flex items-center justify-between py-2.5">
                  <span>
                    {s.name} {!s.active && <Badge>Off</Badge>}
                  </span>
                  <Button variant={s.id === siteId ? 'primary' : 'ghost'} onClick={() => setSiteId(s.id)}>
                    {s.id === siteId ? 'Selected' : 'Open'}
                  </Button>
                </li>
              ))}
              {!sites.data.length && <Empty>No properties yet. Add your first one.</Empty>}
            </ul>
          )}
        </Panel>
      )}
      {wide && site && (
        <Panel title={`Settings · ${site.name}`}>
          <PropertyForm key={site.id} id={site.id} initial={site} onDone={() => {}} />
        </Panel>
      )}
      {!wide && <Panel>Only admins and account managers change property settings.</Panel>}
      <Modal open={adding} onClose={() => setAdding(false)} title="Add property">
        <PropertyForm onDone={() => setAdding(false)} />
      </Modal>
    </div>
  );
}

/* ------------------------------------------------------------- checkpoints */
export function Checkpoints() {
  const { cid, siteId } = useWork();
  const toast = useToast();
  const col = siteId ? paths.siteSub(cid, siteId, 'checkpoints') : null;
  const list = useQuery<CheckpointDoc>(col, [orderBy('name')], `cp-all-${siteId}`);
  const [edit, setEdit] = useState<(Partial<CheckpointDoc> & { id?: string }) | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  const readTag = async () => {
    if (nfcSupport() === 'none') return toast(nfcHelpText(), 'bad');
    setStatus('Hold the phone on the tag…');
    try {
      const t = await scanOnce(setStatus).promise;
      if (t.sun) {
        const r = await call('decodeSunTag', { siteId: siteId!, picc: t.sun.picc, cmac: t.sun.cmac });
        setEdit((e) => ({ ...e, tagType: 'sun', tagUid: r.tagUid }));
        setStatus(`Secure tag verified (${r.tagUid})`);
      } else {
        setEdit((e) => ({ ...e, tagType: 'uid', tagUid: t.tagUid }));
        setStatus(`Tag read: ${t.tagUid}`);
      }
      const dup = list.data.find((c) => c.tagUid === (t.sun ? undefined : t.tagUid) && c.id !== edit?.id);
      if (dup) toast(`That tag is already used by "${dup.name}".`, 'bad');
    } catch (e) {
      setStatus(errorText(e));
    }
  };

  const save = async () => {
    if (!edit?.name?.trim()) return toast('Name the checkpoint.', 'bad');
    if (!edit.tagUid) return toast('Tap the tag to register it.', 'bad');
    setBusy(true);
    try {
      const here = edit.lat == null ? await getFix(4000) : null;
      const data = {
        siteId,
        name: edit.name.trim(),
        tagType: edit.tagType ?? 'uid',
        tagUid: edit.tagUid,
        instructions: (edit.instructions ?? '').trim(),
        requirePhoto: !!edit.requirePhoto,
        active: edit.active ?? true,
        ...(here ? { lat: here.lat, lng: here.lng } : edit.lat != null ? { lat: edit.lat, lng: edit.lng } : {}),
        updatedAt: serverTimestamp()
      };
      if (edit.id) await updateDoc(doc(db, col!, edit.id), { name: data.name, tagType: data.tagType, tagUid: data.tagUid, instructions: data.instructions, requirePhoto: data.requirePhoto, active: data.active, updatedAt: data.updatedAt, ...(here ? { lat: here.lat, lng: here.lng } : {}) });
      else await addDoc(collection(db, col!), { ...data, createdAt: serverTimestamp() });
      toast('Checkpoint saved', 'ok');
      setEdit(null);
      setStatus('');
    } catch (e) {
      toast(errorText(e), 'bad');
    } finally {
      setBusy(false);
    }
  };

  if (!siteId) return <Panel>Pick a property first.</Panel>;
  return (
    <div className="space-y-4">
      <PageTitle back="/manage" action={<Button onClick={() => setEdit({ active: true })}>Add</Button>}>
        Checkpoints
      </PageTitle>
      <Panel>
        {list.loading ? (
          <Loading />
        ) : list.data.length ? (
          <ul className="divide-y divide-ink-700">
            {list.data.map((c) => (
              <li key={c.id}>
                <button type="button" className="flex w-full items-center justify-between gap-3 py-3 text-left" onClick={() => setEdit(c)}>
                  <div>
                    <p className="font-semibold">
                      {c.name} {!c.active && <Badge>Off</Badge>} {c.tagType === 'sun' && <Badge tone="green">Secure</Badge>}
                    </p>
                    <p className="text-xs text-silver-dim">{c.lastScanAt ? `Last scan ${ago(c.lastScanAt)} by ${c.lastScanBy}` : 'Never scanned'}</p>
                  </div>
                  <span className="text-silver-dim">›</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No checkpoints yet. Add one and tap its tag to register it.</Empty>
        )}
      </Panel>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit checkpoint' : 'New checkpoint'}>
        {edit && (
          <div className="space-y-3">
            <Field label="Name">
              <input className="field" value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="e.g. Pool Gate" />
            </Field>
            <Field label="Tag" hint={edit.tagUid ? `${edit.tagType === 'sun' ? 'Secure' : 'Plain'} tag ${edit.tagUid}` : 'Not registered yet'}>
              <Button variant="ghost" onClick={() => void readTag()}>
                {edit.tagUid ? 'Re-register tag' : 'Tap tag to register'}
              </Button>
            </Field>
            {status && <p className="text-sm text-silver">{status}</p>}
            <Field label="Instructions shown when scanned">
              <input className="field" value={edit.instructions ?? ''} onChange={(e) => setEdit({ ...edit, instructions: e.target.value })} />
            </Field>
            <Toggle label="Photo required at this checkpoint" checked={!!edit.requirePhoto} onChange={(v) => setEdit({ ...edit, requirePhoto: v })} />
            <Toggle label="Active" checked={edit.active ?? true} onChange={(v) => setEdit({ ...edit, active: v })} />
            <Button className="w-full" busy={busy} onClick={() => void save()}>
              Save checkpoint
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
}

/* ------------------------------------------------------------------- tours */
export function Tours() {
  const { cid, siteId } = useWork();
  const toast = useToast();
  const cps = useQuery<CheckpointDoc>(siteId ? paths.siteSub(cid, siteId, 'checkpoints') : null, [where('active', '==', true), orderBy('name')], `cps-${siteId}`);
  const tours = useQuery<TourDoc>(siteId ? paths.siteSub(cid, siteId, 'tours') : null, [orderBy('name')], `tours-all-${siteId}`);
  const [edit, setEdit] = useState<(Partial<TourDoc> & { id?: string }) | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (edit && !edit.checkpointIds) setEdit({ ...edit, checkpointIds: [] });
  }, [edit]);

  const toggleCp = (id: string) => {
    const ids = edit?.checkpointIds ?? [];
    setEdit({ ...edit, checkpointIds: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id] });
  };
  const move = (i: number, d: -1 | 1) => {
    const ids = [...(edit?.checkpointIds ?? [])];
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    setEdit({ ...edit, checkpointIds: ids });
  };

  const save = async () => {
    if (!edit?.name?.trim()) return toast('Name the tour.', 'bad');
    if (!edit.checkpointIds?.length) return toast('Pick at least one checkpoint.', 'bad');
    setBusy(true);
    try {
      const data = {
        siteId,
        name: edit.name.trim(),
        checkpointIds: edit.checkpointIds,
        ordered: !!edit.ordered,
        everyMin: Number(edit.everyMin ?? 120),
        allowedMin: Number(edit.allowedMin ?? 60),
        windows: edit.windows ?? [],
        active: edit.active ?? true,
        updatedAt: serverTimestamp()
      };
      if (edit.id) await setDoc(doc(db, paths.siteDoc(cid, siteId!, 'tours', edit.id)), { ...data, createdAt: edit.createdAt ?? serverTimestamp() });
      else await addDoc(collection(db, paths.siteSub(cid, siteId!, 'tours')), { ...data, createdAt: serverTimestamp() });
      toast('Tour saved', 'ok');
      setEdit(null);
    } catch (e) {
      toast(errorText(e), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const name = (id: string) => cps.data.find((c) => c.id === id)?.name ?? '(removed checkpoint)';
  if (!siteId) return <Panel>Pick a property first.</Panel>;
  return (
    <div className="space-y-4">
      <PageTitle back="/manage" action={<Button onClick={() => setEdit({ active: true, everyMin: 120, allowedMin: 60, ordered: false })}>Add</Button>}>
        Tours
      </PageTitle>
      <Panel>
        {tours.loading ? (
          <Loading />
        ) : tours.data.length ? (
          <ul className="divide-y divide-ink-700">
            {tours.data.map((t) => (
              <li key={t.id}>
                <button type="button" className="flex w-full items-center justify-between py-3 text-left" onClick={() => setEdit(t)}>
                  <div>
                    <p className="font-semibold">
                      {t.name} {!t.active && <Badge>Off</Badge>}
                    </p>
                    <p className="text-xs text-silver-dim">
                      {t.checkpointIds.length} checkpoints · {t.everyMin ? `every ${t.everyMin} min` : 'on demand'} · {t.allowedMin} min to finish
                    </p>
                  </div>
                  <span className="text-silver-dim">›</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No tours yet.</Empty>
        )}
      </Panel>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit tour' : 'New tour'}>
        {edit && (
          <div className="space-y-3">
            <Field label="Name">
              <input className="field" value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="e.g. Night Perimeter Patrol" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Due every (min)" hint="0 = on demand">
                <input className="field" type="number" min={0} max={1440} value={edit.everyMin ?? 120} onChange={(e) => setEdit({ ...edit, everyMin: Number(e.target.value) })} />
              </Field>
              <Field label="Time to finish (min)">
                <input className="field" type="number" min={5} max={1440} value={edit.allowedMin ?? 60} onChange={(e) => setEdit({ ...edit, allowedMin: Number(e.target.value) })} />
              </Field>
            </div>
            <Field label="Only between (optional)" hint="Leave empty for all day. Overnight works (22:00 → 06:00).">
              <div className="flex items-center gap-2">
                <input className="field" type="time" value={edit.windows?.[0] ? `${String(Math.floor(edit.windows[0].startMin / 60)).padStart(2, '0')}:${String(edit.windows[0].startMin % 60).padStart(2, '0')}` : ''} onChange={(e) => {
                  const [h, m] = e.target.value.split(':').map(Number);
                  const start = (h ?? 0) * 60 + (m ?? 0);
                  setEdit({ ...edit, windows: e.target.value ? [{ startMin: start, endMin: edit.windows?.[0]?.endMin ?? 360 }] : [] });
                }} />
                <span>→</span>
                <input className="field" type="time" value={edit.windows?.[0] ? `${String(Math.floor(edit.windows[0].endMin / 60) % 24).padStart(2, '0')}:${String(edit.windows[0].endMin % 60).padStart(2, '0')}` : ''} onChange={(e) => {
                  const [h, m] = e.target.value.split(':').map(Number);
                  const end = (h ?? 0) * 60 + (m ?? 0) || 1440;
                  setEdit({ ...edit, windows: e.target.value ? [{ startMin: edit.windows?.[0]?.startMin ?? 1320, endMin: end }] : [] });
                }} />
              </div>
            </Field>
            <Toggle label="Checkpoints must be scanned in order" checked={!!edit.ordered} onChange={(v) => setEdit({ ...edit, ordered: v })} />
            <Toggle label="Active" checked={edit.active ?? true} onChange={(v) => setEdit({ ...edit, active: v })} />
            <p className="hud-label pt-2">Checkpoints {edit.ordered ? '(in order)' : ''}</p>
            <ol className="space-y-1">
              {(edit.checkpointIds ?? []).map((id, i) => (
                <li key={id} className="flex items-center justify-between rounded bg-ink-800 px-3 py-2 text-sm">
                  <span>
                    {i + 1}. {name(id)}
                  </span>
                  <span className="flex gap-1">
                    <button type="button" aria-label="Move up" className="px-2" onClick={() => move(i, -1)}>
                      ↑
                    </button>
                    <button type="button" aria-label="Move down" className="px-2" onClick={() => move(i, 1)}>
                      ↓
                    </button>
                    <button type="button" aria-label="Remove" className="px-2 text-apex-light" onClick={() => toggleCp(id)}>
                      ×
                    </button>
                  </span>
                </li>
              ))}
            </ol>
            <div className="flex flex-wrap gap-2">
              {cps.data
                .filter((c) => !(edit.checkpointIds ?? []).includes(c.id))
                .map((c) => (
                  <button key={c.id} type="button" className="btn-ghost px-2 py-1.5 text-xs" onClick={() => toggleCp(c.id)}>
                    ＋ {c.name}
                  </button>
                ))}
            </div>
            <Button className="w-full" busy={busy} onClick={() => void save()}>
              Save tour
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
}
