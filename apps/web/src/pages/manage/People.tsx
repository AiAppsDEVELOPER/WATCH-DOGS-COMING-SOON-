// People: officers (Employee ID + PIN), supervisors, managers, admins and client-portal users.
import { paths, ROLE_LABELS, type Role, type SiteDoc, type UserDoc } from '@awd/shared';
import { orderBy, where } from 'firebase/firestore';
import { useMemo, useState } from 'react';
import { Badge, Button, Empty, Field, Loading, Modal, PageTitle, Panel, Toggle, useConfirm, useToast } from '../../components/ui';
import { call, errorText } from '../../lib/api';
import { useQuery } from '../../lib/data';
import { fmtPhone } from '../../lib/format';
import { isCompanyWide, useWork } from '../../lib/session';

function newPin(): string {
  const weak = (p: string) => /^(\d)\1+$/.test(p) || '01234567890123456789'.includes(p) || '98765432109876543210'.includes(p);
  for (;;) {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    const p = String(a[0]! % 1_000_000).padStart(6, '0');
    if (!weak(p)) return p;
  }
}

type Draft = { uid?: string; name: string; role: Role; siteIds: string[]; phone: string; loginType: 'pin' | 'email'; employeeId: string; pin: string; email: string; active: boolean };

export function People() {
  const { cid, claims, siteId } = useWork();
  const toast = useToast();
  const confirm = useConfirm();
  const wide = isCompanyWide(claims.role);
  // supervisors see their property's people; admins/managers see everyone
  const users = useQuery<UserDoc>(
    wide ? paths.users(cid) : null,
    [orderBy('name')],
    `users-${cid}`
  );
  const sites = useQuery<SiteDoc>(wide ? paths.sites(cid) : null, [where('active', '==', true), orderBy('name')], `sites-act-${cid}`);
  const siteOptions = wide ? sites.data.map((s) => ({ id: s.id, name: s.name })) : claims.sites.map((id) => ({ id, name: id }));
  const [d, setD] = useState<Draft | null>(null);
  const [shownPin, setShownPin] = useState<{ name: string; emp: string; pin: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('');

  const roles: Role[] = claims.role === 'admin' ? ['officer', 'supervisor', 'manager', 'admin', 'client'] : claims.role === 'manager' ? ['officer', 'supervisor', 'manager', 'client'] : ['officer'];
  const blank = (): Draft => ({ name: '', role: 'officer', siteIds: siteId ? [siteId] : [], phone: '', loginType: 'pin', employeeId: '', pin: newPin(), email: '', active: true });
  const rows = useMemo(() => users.data.filter((u) => !filter || u.siteIds.includes(filter)), [users.data, filter]);

  const save = async () => {
    if (!d) return;
    setBusy(true);
    try {
      if (d.uid) {
        const before = users.data.find((u) => u.id === d.uid);
        const removed = before?.siteIds.some((s) => !d.siteIds.includes(s));
        let reason: string | undefined;
        if (removed || (before?.active && !d.active)) {
          reason = (await confirm.ask('Reason needed', 'Removing someone from a property or turning them off needs a reason (kept in the audit log).', { reason: true })) ?? undefined;
          if (!reason) return;
        }
        await call('updateUser', { uid: d.uid, name: d.name, role: d.role, siteIds: d.siteIds, phone: d.phone || null, active: d.active, ...(reason ? { reason } : {}) });
        toast('Saved', 'ok');
      } else if (d.role === 'client') {
        await call('inviteClient', { email: d.email, name: d.name, siteIds: d.siteIds });
        toast(`Invite emailed to ${d.email}`, 'ok');
      } else if (d.loginType === 'pin') {
        await call('createUser', { loginType: 'pin', name: d.name, role: d.role as 'officer' | 'supervisor', siteIds: d.siteIds, employeeId: d.employeeId, pin: d.pin, active: true, ...(d.phone ? { phone: d.phone } : {}) });
        setShownPin({ name: d.name, emp: d.employeeId.toUpperCase(), pin: d.pin });
      } else {
        await call('createUser', { loginType: 'email', name: d.name, role: d.role, siteIds: d.siteIds, email: d.email, active: true, ...(d.phone ? { phone: d.phone } : {}) });
        toast(`Invite emailed to ${d.email}`, 'ok');
      }
      setD(null);
    } catch (e) {
      toast(errorText(e), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const resetPin = async (u: UserDoc & { id: string }) => {
    const pin = newPin();
    try {
      await call('setPin', { uid: u.id, pin });
      setShownPin({ name: u.name, emp: u.employeeId ?? '', pin });
      setD(null);
    } catch (e) {
      toast(errorText(e), 'bad');
    }
  };

  return (
    <div className="space-y-4">
      <PageTitle back="/manage" action={<Button onClick={() => setD(blank())}>Add person</Button>}>
        People
      </PageTitle>
      {!wide && <Panel>Supervisors can add officers to their own properties. Ask an admin to change other accounts.</Panel>}
      {wide && (
        <Panel
          action={
            <select className="rounded border border-ink-600 bg-ink-900 px-2 py-1 text-sm" value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="">All properties</option>
              {siteOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          }
          title={`${rows.length} people`}
        >
          {users.loading ? (
            <Loading />
          ) : rows.length ? (
            <ul className="divide-y divide-ink-700">
              {rows.map((u) => (
                <li key={u.id}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-3 py-3 text-left"
                    onClick={() => setD({ uid: u.id, name: u.name, role: u.role, siteIds: u.siteIds, phone: u.phone ?? '', loginType: u.loginType, employeeId: u.employeeId ?? '', pin: '', email: u.email ?? '', active: u.active })}
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold">
                        {u.name} {!u.active && <Badge tone="red">Off</Badge>}
                      </p>
                      <p className="truncate text-xs text-silver-dim">
                        {ROLE_LABELS[u.role]} · {u.employeeId ? `ID ${u.employeeId}` : u.email} {u.phone ? `· ${fmtPhone(u.phone)}` : ''}
                      </p>
                    </div>
                    <span className="text-silver-dim">›</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No people yet.</Empty>
          )}
        </Panel>
      )}

      <Modal open={!!d} onClose={() => setD(null)} title={d?.uid ? 'Edit person' : 'Add person'}>
        {d && (
          <div className="space-y-3">
            <Field label="Full name">
              <input className="field" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />
            </Field>
            <Field label="Role">
              <select className="field" value={d.role} disabled={!!d.uid && !wide} onChange={(e) => {
                const role = e.target.value as Role;
                setD({ ...d, role, loginType: role === 'officer' || role === 'supervisor' ? d.loginType : 'email', siteIds: role === 'officer' ? d.siteIds.slice(0, 1) : d.siteIds });
              }}>
                {roles.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </Field>
            {d.role !== 'admin' && d.role !== 'manager' && (
              <Field label={d.role === 'officer' ? 'Post (one property)' : 'Properties'}>
                <div className="max-h-48 space-y-1 overflow-y-auto rounded border border-ink-700 p-2">
                  {siteOptions.map((s) => (
                    <label key={s.id} className="flex items-center gap-2 py-1 text-sm">
                      <input
                        type={d.role === 'officer' ? 'radio' : 'checkbox'}
                        name="sites"
                        checked={d.siteIds.includes(s.id)}
                        onChange={(e) =>
                          setD({ ...d, siteIds: d.role === 'officer' ? [s.id] : e.target.checked ? [...d.siteIds, s.id] : d.siteIds.filter((x) => x !== s.id) })
                        }
                      />
                      {s.name}
                    </label>
                  ))}
                </div>
              </Field>
            )}
            <Field label="Phone (optional)">
              <input className="field" type="tel" value={d.phone} onChange={(e) => setD({ ...d, phone: e.target.value })} />
            </Field>
            {!d.uid && (d.role === 'officer' || d.role === 'supervisor') && (
              <div className="grid grid-cols-2 gap-1 rounded bg-ink-950 p-1">
                {(['pin', 'email'] as const).map((m) => (
                  <button key={m} type="button" onClick={() => setD({ ...d, loginType: m })} className={`rounded py-1.5 text-xs font-semibold uppercase ${d.loginType === m ? 'bg-apex' : 'text-silver-dim'}`}>
                    {m === 'pin' ? 'Employee ID + PIN' : 'Email'}
                  </button>
                ))}
              </div>
            )}
            {!d.uid && d.loginType === 'pin' && d.role !== 'client' && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Employee ID">
                  <input className="field uppercase" value={d.employeeId} onChange={(e) => setD({ ...d, employeeId: e.target.value })} />
                </Field>
                <Field label="PIN" hint="Shown once after saving">
                  <div className="flex gap-1">
                    <input className="field font-mono" value={d.pin} maxLength={6} inputMode="numeric" onChange={(e) => setD({ ...d, pin: e.target.value.replace(/\D/g, '') })} />
                    <button type="button" className="btn-ghost px-2" onClick={() => setD({ ...d, pin: newPin() })} aria-label="New random PIN">
                      ↻
                    </button>
                  </div>
                </Field>
              </div>
            )}
            {!d.uid && (d.loginType === 'email' || d.role === 'client') && (
              <Field label="Email" hint="They'll get an email to set their password">
                <input className="field" type="email" value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} />
              </Field>
            )}
            {d.uid && <Toggle label="Account active" checked={d.active} onChange={(v) => setD({ ...d, active: v })} />}
            <Button className="w-full" busy={busy} onClick={() => void save()}>
              {d.uid ? 'Save' : d.role === 'client' || d.loginType === 'email' ? 'Create and email invite' : 'Create officer'}
            </Button>
            {d.uid && d.loginType === 'pin' && (
              <Button variant="ghost" className="w-full" onClick={() => void resetPin(users.data.find((u) => u.id === d.uid)!)}>
                Reset PIN
              </Button>
            )}
          </div>
        )}
      </Modal>

      <Modal open={!!shownPin} onClose={() => setShownPin(null)} title="Sign-in for the officer">
        {shownPin && (
          <div className="space-y-3 text-center">
            <p>{shownPin.name}</p>
            <p className="hud-label">Employee ID</p>
            <p className="font-mono text-2xl">{shownPin.emp}</p>
            <p className="hud-label">PIN</p>
            <p className="font-mono text-4xl tracking-[0.3em] text-apex-light">{shownPin.pin}</p>
            <p className="text-xs text-silver-dim">Give this to the officer now. It won't be shown again (you can reset it).</p>
          </div>
        )}
      </Modal>
      {confirm.node}
    </div>
  );
}
