// Reports center: filter, review, amend (with history), share with or hide from the client, email, PDF.
import { paths, REPORT_PRIORITIES, type ReportDoc, type ReportPriority, type ReportRevisionDoc } from '@awd/shared';
import { limit, orderBy, where, type QueryConstraint } from 'firebase/firestore';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ReportView } from '../../components/ReportView';
import { Badge, Button, Empty, Field, Loading, Modal, PageTitle, Panel, Toggle, useToast } from '../../components/ui';
import { call, errorText } from '../../lib/api';
import { useDoc, useQuery } from '../../lib/data';
import { downloadBase64, when } from '../../lib/format';
import { useWork } from '../../lib/session';

export function ReportsAdmin() {
  const { cid, siteId, site } = useWork();
  const [filter, setFilter] = useState<'all' | 'new' | 'high'>('all');
  const cons: QueryConstraint[] =
    filter === 'new' ? [where('status', '==', 'submitted'), orderBy('serverAt', 'desc'), limit(100)] : [orderBy('serverAt', 'desc'), limit(100)];
  const list = useQuery<ReportDoc>(siteId ? paths.siteSub(cid, siteId, 'reports') : null, cons, `reports-${siteId}-${filter}`);
  const rows = filter === 'high' ? list.data.filter((r) => r.priority === 'High' || r.priority === 'Critical') : list.data;
  if (!siteId) return <Panel>Pick a property first.</Panel>;
  return (
    <div className="space-y-4">
      <PageTitle back="/manage">Reports</PageTitle>
      <div className="flex gap-2">
        {(['all', 'new', 'high'] as const).map((f) => (
          <button key={f} type="button" onClick={() => setFilter(f)} className={filter === f ? 'btn-primary' : 'btn-ghost'}>
            {f === 'all' ? 'All' : f === 'new' ? 'Not reviewed' : 'High priority'}
          </button>
        ))}
      </div>
      <Panel>
        {list.loading ? (
          <Loading />
        ) : rows.length ? (
          <ul className="divide-y divide-ink-700">
            {rows.map((r) => (
              <li key={r.id}>
                <Link to={`/manage/reports/${r.id}`} className="flex items-center justify-between gap-3 py-3 hover:text-white">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{r.title}</p>
                    <p className="text-xs text-silver-dim">
                      {r.type} · {r.officerName} · {when(r.serverAt, site?.timeZone)}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    {r.status === 'submitted' && <Badge tone="blue">New</Badge>}
                    {!r.clientVisible && <Badge>Internal</Badge>}
                    <Badge tone={r.priority === 'High' || r.priority === 'Critical' ? 'red' : 'gray'}>{r.priority}</Badge>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No reports.</Empty>
        )}
      </Panel>
    </div>
  );
}

export function ReportAdmin() {
  const { id } = useParams();
  const { cid, siteId, site } = useWork();
  const toast = useToast();
  const path = siteId && id ? paths.siteDoc(cid, siteId, 'reports', id) : null;
  const r = useDoc<ReportDoc>(path);
  const revs = useQuery<ReportRevisionDoc>(path && `${path}/revisions`, [orderBy('at', 'desc'), limit(50)], `revs-${id}`);
  const [busy, setBusy] = useState('');
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<ReportPriority>('Normal');
  const [narr, setNarr] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [extra, setExtra] = useState('');

  if (r.loading) return <Loading />;
  if (!r.data) return <Panel>Report not found.</Panel>;
  const rep = r.data;
  const textFields = rep.templateSnapshot.fields.filter((f) => f.type === 'text' || f.type === 'textarea');

  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try {
      await fn();
      toast(ok, 'ok');
    } catch (e) {
      toast(errorText(e), 'bad');
    } finally {
      setBusy('');
    }
  };

  const openEdit = () => {
    setTitle(rep.title);
    setPriority(rep.priority);
    setNarr(Object.fromEntries(textFields.map((f) => [f.id, String(rep.values[f.id] ?? '')])));
    setReason('');
    setEditing(true);
  };
  const saveEdit = () =>
    run(
      'amend',
      async () => {
        const changed = Object.fromEntries(Object.entries(narr).filter(([k, v]) => v !== String(rep.values[k] ?? '')).map(([k, v]) => [k, v || undefined]));
        await call('amendReport', {
          siteId: siteId!,
          reportId: rep.id,
          ...(title !== rep.title ? { title } : {}),
          ...(priority !== rep.priority ? { priority } : {}),
          ...(Object.keys(changed).length ? { values: changed } : {}),
          reason
        });
        setEditing(false);
      },
      'Report amended'
    );

  return (
    <div className="space-y-4">
      <PageTitle back="/manage/reports">{rep.title}</PageTitle>
      <Panel>
        <div className="mb-4 flex flex-wrap gap-2">
          <Button variant="ghost" busy={busy === 'pdf'} onClick={() => void run('pdf', async () => {
            const f = await call('exportReportPdf', { siteId: siteId!, reportId: rep.id });
            downloadBase64(f.base64, f.fileName);
          }, 'PDF ready')}>
            PDF
          </Button>
          <Button variant="ghost" busy={busy === 'email'} onClick={() => void run('email', async () => {
            const extraTo = extra.split(/[,\s]+/).filter(Boolean);
            await call('emailReport', { siteId: siteId!, reportId: rep.id, extraTo });
          }, 'Email queued')}>
            Email to property manager
          </Button>
          <Button variant="ghost" onClick={openEdit}>
            Amend
          </Button>
        </div>
        <Toggle
          label={rep.clientVisible ? 'Visible to the client portal' : 'Hidden from the client (internal)'}
          checked={rep.clientVisible}
          onChange={(v) => void run('vis', () => call('setClientVisible', { siteId: siteId!, reportId: rep.id, clientVisible: v }), v ? 'Shared with client' : 'Hidden from client')}
        />
        <Field label="Also email (optional)" hint="Extra addresses, separated by commas">
          <input className="field" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="name@example.com" />
        </Field>
      </Panel>
      <Panel>
        <ReportView report={rep} tz={site?.timeZone} showInternal />
      </Panel>
      <Panel title="History">
        {revs.data.length ? (
          <ul className="space-y-2 text-sm">
            {revs.data.map((v) => (
              <li key={v.id}>
                <b>{v.byName}</b> · {when(v.at, site?.timeZone)} — {v.reason}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Not changed since it was filed.</Empty>
        )}
      </Panel>

      <Modal open={editing} onClose={() => setEditing(false)} title="Amend report">
        <div className="space-y-3">
          <Field label="Title">
            <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="Priority">
            <select className="field" value={priority} onChange={(e) => setPriority(e.target.value as ReportPriority)}>
              {REPORT_PRIORITIES.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </Field>
          {textFields.map((f) => (
            <Field key={f.id} label={f.label}>
              <textarea className="field min-h-20" value={narr[f.id] ?? ''} onChange={(e) => setNarr((x) => ({ ...x, [f.id]: e.target.value }))} />
            </Field>
          ))}
          <Field label="Why are you changing it? (required)">
            <input className="field" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Button className="w-full" busy={busy === 'amend'} disabled={reason.trim().length < 3} onClick={() => void saveEdit()}>
            Save — original is kept in History
          </Button>
        </div>
      </Modal>
    </div>
  );
}
