// Report forms: build or edit templates. Every save publishes a new version; old reports keep theirs.
import { FIELD_TYPE_LABELS, FIELD_TYPES, paths, REPORT_PRIORITIES, STARTER_TEMPLATES, type FieldType, type TemplateDoc, type TemplateInput } from '@awd/shared';
import { orderBy } from 'firebase/firestore';
import { useState } from 'react';
import { Badge, Button, Empty, Field, Loading, Modal, PageTitle, Panel, Toggle, useToast } from '../../components/ui';
import { call, errorText } from '../../lib/api';
import { useQuery } from '../../lib/data';
import { isCompanyWide, useWork } from '../../lib/session';

type Draft = TemplateInput & { id?: string };

export function Templates() {
  const { cid, claims, siteId } = useWork();
  const toast = useToast();
  const list = useQuery<TemplateDoc>(paths.reportTemplates(cid), [orderBy('order')], `tpl-all-${cid}`);
  const [d, setD] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const wide = isCompanyWide(claims.role);

  const publish = async (draft: Draft) => {
    const { id, ...template } = draft;
    await call('publishTemplate', { ...(id ? { templateId: id } : {}), template: { ...template, siteId: wide ? template.siteId : siteId } });
  };

  const save = async () => {
    if (!d) return;
    setBusy(true);
    try {
      await publish(d);
      toast('Published', 'ok');
      setD(null);
    } catch (e) {
      toast(errorText(e), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const installStarters = async () => {
    setBusy(true);
    try {
      const have = new Set(list.data.map((t) => t.name));
      for (const { key: _k, ...t } of STARTER_TEMPLATES) if (!have.has(t.name)) await publish(t);
      toast('Starter forms added', 'ok');
    } catch (e) {
      toast(errorText(e), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const setField = (i: number, patch: Partial<TemplateInput['fields'][number]>) => d && setD({ ...d, fields: d.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  const moveField = (i: number, dir: -1 | 1) => {
    if (!d) return;
    const f = [...d.fields];
    const j = i + dir;
    if (j < 0 || j >= f.length) return;
    [f[i], f[j]] = [f[j]!, f[i]!];
    setD({ ...d, fields: f });
  };

  return (
    <div className="space-y-4">
      <PageTitle
        back="/manage"
        action={
          <Button onClick={() => setD({ siteId: wide ? null : siteId, name: '', type: '', description: '', managersOnly: false, order: 100, defaultPriority: 'Normal', clientVisibleByDefault: true, emailOnSubmit: false, active: true, fields: [{ id: 'narrative', type: 'textarea', label: 'Narrative', required: true }] })}>
            New form
          </Button>
        }
      >
        Report forms
      </PageTitle>
      <Panel>
        {list.loading ? (
          <Loading />
        ) : list.data.length ? (
          <ul className="divide-y divide-ink-700">
            {list.data.map((t) => (
              <li key={t.id}>
                <button type="button" className="flex w-full items-center justify-between py-3 text-left" onClick={() => setD({ ...t, id: t.id })}>
                  <div>
                    <p className="font-semibold">
                      {t.name} {!t.active && <Badge>Off</Badge>} {t.managersOnly && <Badge tone="blue">Supervisors</Badge>} {!t.clientVisibleByDefault && <Badge>Internal</Badge>}
                    </p>
                    <p className="text-xs text-silver-dim">
                      {t.fields.length} fields · v{t.version} · {t.siteId ? 'one property' : 'all properties'}
                    </p>
                  </div>
                  <span className="text-silver-dim">›</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No forms yet.</Empty>
        )}
        {wide && (
          <Button variant="ghost" className="mt-3" busy={busy} onClick={() => void installStarters()}>
            Add the 8 starter forms
          </Button>
        )}
      </Panel>

      <Modal open={!!d} onClose={() => setD(null)} title={d?.id ? 'Edit form' : 'New form'}>
        {d && (
          <div className="space-y-3">
            <Field label="Form name">
              <input className="field" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />
            </Field>
            <Field label="Report type" hint="Shown on reports and emails, e.g. Incident">
              <input className="field" value={d.type} onChange={(e) => setD({ ...d, type: e.target.value })} />
            </Field>
            <Field label="Description">
              <input className="field" value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} />
            </Field>
            <Field label="Default priority">
              <select className="field" value={d.defaultPriority} onChange={(e) => setD({ ...d, defaultPriority: e.target.value as Draft['defaultPriority'] })}>
                {REPORT_PRIORITIES.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </Field>
            <Toggle label="Client sees these reports" checked={d.clientVisibleByDefault} onChange={(v) => setD({ ...d, clientVisibleByDefault: v })} />
            <Toggle label="Email the property manager right away" checked={d.emailOnSubmit} onChange={(v) => setD({ ...d, emailOnSubmit: v })} />
            <Toggle label="Supervisors and managers only" checked={d.managersOnly} onChange={(v) => setD({ ...d, managersOnly: v })} />
            <Toggle label="Active" checked={d.active} onChange={(v) => setD({ ...d, active: v })} />

            <p className="hud-label pt-2">Fields</p>
            <ol className="space-y-2">
              {d.fields.map((f, i) => (
                <li key={i} className="space-y-2 rounded bg-ink-800 p-3">
                  <div className="flex gap-2">
                    <input className="field" value={f.label} placeholder="Label" onChange={(e) => setField(i, { label: e.target.value, ...(d.id ? {} : { id: e.target.value.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^[^a-zA-Z]+/, '').slice(0, 30) || `f${i}` }) })} />
                    <select className="field w-40" value={f.type} onChange={(e) => setField(i, { type: e.target.value as FieldType })}>
                      {FIELD_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {FIELD_TYPE_LABELS[t]}
                        </option>
                      ))}
                    </select>
                  </div>
                  {f.type === 'select' && (
                    <textarea className="field min-h-16 text-sm" placeholder="Options, one per line" value={(f.options ?? []).join('\n')} onChange={(e) => setField(i, { options: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean) })} />
                  )}
                  <div className="flex items-center justify-between">
                    {f.type !== 'section' ? (
                      <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={f.required} onChange={(e) => setField(i, { required: e.target.checked })} /> Required
                      </label>
                    ) : (
                      <span />
                    )}
                    <span className="flex gap-1 text-sm">
                      <button type="button" className="px-2" onClick={() => moveField(i, -1)} aria-label="Move up">↑</button>
                      <button type="button" className="px-2" onClick={() => moveField(i, 1)} aria-label="Move down">↓</button>
                      <button type="button" className="px-2 text-apex-light" onClick={() => setD({ ...d, fields: d.fields.filter((_, j) => j !== i) })} aria-label="Remove field">×</button>
                    </span>
                  </div>
                </li>
              ))}
            </ol>
            <Button variant="ghost" onClick={() => setD({ ...d, fields: [...d.fields, { id: `f${Date.now().toString(36)}`, type: 'text', label: 'New field', required: false }] })}>
              ＋ Add field
            </Button>
            <Button className="w-full" busy={busy} onClick={() => void save()}>
              Publish
            </Button>
            {d.id && <p className="text-xs text-silver-dim">Publishing makes a new version. Reports already filed keep the version they used.</p>}
          </div>
        )}
      </Modal>
    </div>
  );
}
