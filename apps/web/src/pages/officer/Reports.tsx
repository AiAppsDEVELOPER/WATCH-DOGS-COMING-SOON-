// Officer reports: my recent reports, pick a template, fill it in.
import { paths, type ReportDoc, type TemplateDoc } from '@awd/shared';
import { limit, orderBy, where } from 'firebase/firestore';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ReportForm } from '../../components/ReportForm';
import { ReportView } from '../../components/ReportView';
import { Badge, Empty, Loading, PageTitle, Panel } from '../../components/ui';
import { useDoc, useQuery } from '../../lib/data';
import { when } from '../../lib/format';
import { useWork } from '../../lib/session';

export function MyReports() {
  const { cid, siteId, user, site } = useWork();
  const list = useQuery<ReportDoc>(siteId ? paths.siteSub(cid, siteId, 'reports') : null, [where('officerId', '==', user.uid), orderBy('serverAt', 'desc'), limit(30)], `myreports-${siteId}`);
  return (
    <div className="space-y-4">
      <PageTitle action={<Link to="/reports/new" className="btn-primary">New</Link>}>My reports</PageTitle>
      <Panel>
        {list.loading ? (
          <Loading />
        ) : list.data.length ? (
          <ul className="divide-y divide-ink-700">
            {list.data.map((r) => (
              <li key={r.id}>
                <Link to={`/reports/${r.id}`} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{r.title}</p>
                    <p className="text-xs text-silver-dim">
                      {r.type} · {when(r.serverAt, site?.timeZone)}
                    </p>
                  </div>
                  <Badge tone={r.priority === 'High' || r.priority === 'Critical' ? 'red' : 'gray'}>{r.priority}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No reports yet. Reports you send show up here once the server has them.</Empty>
        )}
      </Panel>
    </div>
  );
}

export function MyReport() {
  const { id } = useParams();
  const { cid, siteId, site } = useWork();
  const r = useDoc<ReportDoc>(siteId && id ? paths.siteDoc(cid, siteId, 'reports', id) : null);
  if (r.loading) return <Loading />;
  if (!r.data) return <Panel>Report not found (it may still be sending).</Panel>;
  return (
    <div>
      <PageTitle back="/reports">{r.data.title}</PageTitle>
      <Panel>
        <ReportView report={r.data} tz={site?.timeZone} />
      </Panel>
    </div>
  );
}

export function NewReport() {
  const { cid, siteId, role } = useWork();
  const { templateId } = useParams();
  const nav = useNavigate();
  const all = useQuery<TemplateDoc>(paths.reportTemplates(cid), [where('active', '==', true)], `templates-${cid}`);
  const usable = all.data
    .filter((t) => (t.siteId === null || t.siteId === siteId) && (!t.managersOnly || role !== 'officer'))
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));

  if (!siteId) return <Panel>No property assigned.</Panel>;
  if (all.loading) return <Loading />;

  if (!templateId) {
    return (
      <div className="space-y-4">
        <PageTitle back="/reports">New report</PageTitle>
        <div className="grid gap-3 sm:grid-cols-2">
          {usable.map((t) => (
            <Link key={t.id} to={`/reports/new/${t.id}`} className="hud-panel block p-4 transition active:scale-[0.99]">
              <p className="font-hud text-base font-bold uppercase tracking-wide">{t.name}</p>
              {t.description && <p className="mt-1 text-sm text-silver-dim">{t.description}</p>}
            </Link>
          ))}
          {!usable.length && <Empty>No report forms are set up yet.</Empty>}
        </div>
      </div>
    );
  }

  const t = usable.find((x) => x.id === templateId);
  if (!t) return <Panel>This report form isn't available.</Panel>;
  return (
    <div>
      <PageTitle back="/reports/new">{t.name}</PageTitle>
      <Panel>
        <ReportForm templateId={t.id} template={t} onSent={() => nav('/reports')} />
      </Panel>
    </div>
  );
}
