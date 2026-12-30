// Shows a filed report with its photos (photos load from Storage with the viewer's own access).
import { photoPathsIn, type ReportDoc, type TemplateField } from '@awd/shared';
import { getDownloadURL, ref } from 'firebase/storage';
import { useEffect, useState } from 'react';
import { storage } from '../lib/firebase';
import { when } from '../lib/format';
import { Badge } from './ui';

function StoredImage({ path, alt }: { path: string; alt: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    getDownloadURL(ref(storage, path))
      .then((u) => live && setUrl(u))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [path]);
  if (failed) return <div className="flex h-28 w-28 items-center justify-center rounded bg-ink-800 text-center text-xs text-silver-dim">Photo still uploading</div>;
  if (!url) return <div className="h-28 w-28 animate-pulse rounded bg-ink-800" />;
  return (
    <a href={url} target="_blank" rel="noreferrer">
      <img src={url} alt={alt} className="h-28 w-28 rounded object-cover" />
    </a>
  );
}

const priorityTone = (p: string) => (p === 'Critical' || p === 'High' ? 'red' : p === 'Low' ? 'gray' : 'blue') as 'red' | 'gray' | 'blue';

function answer(f: TemplateField, v: unknown, tz?: string): string | null {
  if (v === undefined || v === null || v === '') return null;
  if (f.type === 'checkbox') return v ? 'Yes' : 'No';
  if (f.type === 'datetime' && typeof v === 'number') return when(v, tz);
  return String(v);
}

export function ReportView({ report, tz, showInternal }: { report: ReportDoc & { id: string }; tz?: string; showInternal?: boolean }) {
  const fields = report.templateSnapshot?.fields ?? [];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={priorityTone(report.priority)}>{report.priority}</Badge>
        <Badge>{report.type}</Badge>
        {report.status === 'amended' && <Badge tone="amber">Amended</Badge>}
        {showInternal && !report.clientVisible && <Badge tone="gray">Hidden from client</Badge>}
        {showInternal && report.emailedAt && <Badge tone="green">Emailed</Badge>}
      </div>
      <p className="text-sm text-silver-dim">
        {when(report.serverAt, tz)} · {report.officerName}
      </p>
      <dl className="space-y-3">
        {fields.map((f) => {
          const v = report.values?.[f.id];
          if (f.type === 'section') return <h3 key={f.id} className="hud-label pt-2 text-apex-light">{f.label}</h3>;
          if (f.type === 'livephoto' || f.type === 'galleryphoto' || f.type === 'signature') {
            const list = f.type === 'signature' ? (typeof v === 'string' ? [v] : []) : Array.isArray(v) ? (v as string[]) : [];
            if (!list.length) return null;
            return (
              <div key={f.id}>
                <dt className="hud-label mb-1.5">{f.label}</dt>
                <dd className="flex flex-wrap gap-2">
                  {list.map((p) => (
                    <StoredImage key={p} path={p} alt={f.label} />
                  ))}
                </dd>
              </div>
            );
          }
          const text = answer(f, v, tz);
          if (text === null) return null;
          return (
            <div key={f.id}>
              <dt className="hud-label">{f.label}</dt>
              <dd className="whitespace-pre-wrap text-slate-100">{text}</dd>
            </div>
          );
        })}
      </dl>
      {showInternal && photoPathsIn(fields, report.values ?? {}).length === 0 && null}
    </div>
  );
}
