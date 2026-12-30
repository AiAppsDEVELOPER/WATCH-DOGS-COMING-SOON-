// Fills in any report template (11 field types). Photos are shrunk and queued for upload;
// the report itself goes through the inbox, so it works with no signal.
import { buildReportValuesSchema, LIMITS, storagePaths, type ReportPriority, type TemplateField, type TemplateDoc } from '@awd/shared';
import { useMemo, useRef, useState } from 'react';
import { getFix } from '../lib/device';
import { clientId } from '../lib/ids';
import { sendToInbox } from '../lib/inbox';
import { queuePhoto, shrinkImage } from '../lib/photos';
import { useWork } from '../lib/session';
import { SignaturePad } from './SignaturePad';
import { Button, Field, Toggle, useToast } from './ui';

type Photo = { path: string; url: string };

export function ReportForm({ templateId, template, onSent }: { templateId: string; template: TemplateDoc; onSent: (id: string) => void }) {
  const { cid, user, siteId } = useWork();
  const toast = useToast();
  const reportId = useMemo(() => clientId('rp'), []);
  const [title, setTitle] = useState(template.name);
  const [priority, setPriority] = useState<ReportPriority>(template.defaultPriority);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [photos, setPhotos] = useState<Record<string, Photo[]>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const counter = useRef(0);

  const setV = (id: string, v: unknown) => setValues((x) => ({ ...x, [id]: v }));

  async function addPhoto(f: TemplateField, file: File) {
    try {
      const blob = await shrinkImage(file);
      const name = `${f.id}_${++counter.current}_${Date.now()}.jpg`;
      const path = storagePaths.reportPhoto(cid, siteId!, reportId, name);
      await queuePhoto(path, blob);
      const list = [...(photos[f.id] ?? []), { path, url: URL.createObjectURL(blob) }];
      setPhotos((x) => ({ ...x, [f.id]: list }));
      setV(f.id, list.map((p) => p.path));
    } catch (e) {
      toast((e as Error).message, 'bad');
    }
  }
  function removePhoto(f: TemplateField, path: string) {
    const list = (photos[f.id] ?? []).filter((p) => p.path !== path);
    setPhotos((x) => ({ ...x, [f.id]: list }));
    setV(f.id, list.length ? list.map((p) => p.path) : undefined);
  }
  async function setSignature(f: TemplateField, png: Blob | null) {
    if (!png) return setV(f.id, undefined);
    const path = storagePaths.reportPhoto(cid, siteId!, reportId, `${f.id}_signature.png`);
    await queuePhoto(path, png, 'image/png');
    setV(f.id, path);
  }

  async function submit() {
    if (!siteId) return;
    const clean = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined && v !== ''));
    const check = buildReportValuesSchema(template.fields).safeParse(clean);
    if (!check.success) {
      const errs: Record<string, string> = {};
      for (const i of check.error.issues) errs[String(i.path[0])] = i.message.replace(/^Required$/, 'Required');
      setErrors(errs);
      toast('Fill in the highlighted fields.', 'bad');
      return;
    }
    if (!title.trim()) return toast('Give the report a title.', 'bad');
    setErrors({});
    setBusy(true);
    const gps = await getFix(5000);
    sendToInbox(
      cid,
      user.uid,
      'report',
      siteId,
      { templateId, templateVersion: template.version, title: title.trim(), priority, values: clean, deviceAt: Date.now(), ...(gps ? { gps } : {}) },
      reportId
    );
    setBusy(false);
    toast(navigator.onLine ? 'Report sent ✓' : 'Saved — it will send when you have signal', 'ok');
    onSent(reportId);
  }

  return (
    <div className="space-y-5">
      {template.description && <p className="text-sm text-silver-dim">{template.description}</p>}
      <Field label="Title">
        <input className="field" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label="Priority">
        <div className="grid grid-cols-4 gap-2">
          {(['Low', 'Normal', 'High', 'Critical'] as const).map((p) => (
            <button key={p} type="button" onClick={() => setPriority(p)} className={priority === p ? 'btn-primary px-1' : 'btn-ghost px-1'}>
              {p}
            </button>
          ))}
        </div>
      </Field>

      {template.fields.map((f) => {
        const err = errors[f.id];
        const label = f.label + (f.required ? ' *' : '');
        switch (f.type) {
          case 'section':
            return (
              <div key={f.id} className="border-b border-ink-700 pb-1 pt-2">
                <h3 className="hud-label text-apex-light">{f.label}</h3>
                {f.help && <p className="mt-1 text-xs text-silver-dim">{f.help}</p>}
              </div>
            );
          case 'text':
            return (
              <Field key={f.id} label={label} hint={f.help} error={err}>
                <input className="field" maxLength={LIMITS.shortTextMax} value={String(values[f.id] ?? '')} onChange={(e) => setV(f.id, e.target.value)} />
              </Field>
            );
          case 'textarea':
            return (
              <Field key={f.id} label={label} hint={f.help} error={err}>
                <textarea className="field min-h-32" maxLength={LIMITS.longTextMax} value={String(values[f.id] ?? '')} onChange={(e) => setV(f.id, e.target.value)} />
              </Field>
            );
          case 'number':
            return (
              <Field key={f.id} label={label} hint={f.help} error={err}>
                <input className="field" type="number" inputMode="decimal" value={values[f.id] === undefined ? '' : String(values[f.id])} onChange={(e) => setV(f.id, e.target.value === '' ? undefined : Number(e.target.value))} />
              </Field>
            );
          case 'datetime':
            return (
              <Field key={f.id} label={label} hint={f.help} error={err}>
                <input className="field" type="datetime-local" onChange={(e) => setV(f.id, e.target.value ? new Date(e.target.value).getTime() : undefined)} />
              </Field>
            );
          case 'select':
            return (
              <Field key={f.id} label={label} hint={f.help} error={err}>
                <select className="field" value={String(values[f.id] ?? '')} onChange={(e) => setV(f.id, e.target.value || undefined)}>
                  <option value="">Choose…</option>
                  {f.options?.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              </Field>
            );
          case 'yesno':
            return (
              <Field key={f.id} label={label} hint={f.help} error={err}>
                <div className="grid grid-cols-2 gap-2">
                  {(['Yes', 'No'] as const).map((o) => (
                    <button key={o} type="button" onClick={() => setV(f.id, o)} className={values[f.id] === o ? 'btn-primary' : 'btn-ghost'}>
                      {o}
                    </button>
                  ))}
                </div>
              </Field>
            );
          case 'checkbox':
            return <Toggle key={f.id} label={label} checked={!!values[f.id]} onChange={(v) => setV(f.id, v)} />;
          case 'livephoto':
          case 'galleryphoto': {
            const list = photos[f.id] ?? [];
            const max = f.maxPhotos ?? LIMITS.photosPerReport;
            return (
              <Field key={f.id} label={`${label} (${list.length}/${max})`} hint={f.type === 'livephoto' ? 'Camera only' : undefined} error={err}>
                <div className="flex flex-wrap gap-2">
                  {list.map((p) => (
                    <div key={p.path} className="relative">
                      <img src={p.url} alt="" className="h-20 w-20 rounded object-cover" />
                      <button type="button" aria-label="Remove photo" onClick={() => removePhoto(f, p.path)} className="absolute -right-1 -top-1 h-6 w-6 rounded-full bg-apex text-sm font-bold">
                        ×
                      </button>
                    </div>
                  ))}
                  {list.length < max && (
                    <label className="flex h-20 w-20 cursor-pointer flex-col items-center justify-center rounded border border-dashed border-ink-600 text-xs text-silver-dim">
                      <span className="text-2xl">＋</span>
                      {f.type === 'livephoto' ? 'Camera' : 'Photo'}
                      <input
                        type="file"
                        accept="image/*"
                        {...(f.type === 'livephoto' ? { capture: 'environment' as const } : {})}
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void addPhoto(f, file);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  )}
                </div>
              </Field>
            );
          }
          case 'signature':
            return (
              <Field key={f.id} label={label} error={err}>
                <SignaturePad onDone={(b) => void setSignature(f, b)} onClear={() => void setSignature(f, null)} />
              </Field>
            );
        }
      })}

      <Button className="w-full py-3.5" busy={busy} onClick={submit}>
        Submit report
      </Button>
    </div>
  );
}
