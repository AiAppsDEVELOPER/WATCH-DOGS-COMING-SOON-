// Small building blocks in the Apex HUD style.
import { createContext, useCallback, useContext, useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Link } from 'react-router-dom';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Panel({ title, action, children, className }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('hud-panel p-4', className)}>
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {title && <h2 className="hud-label">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function PageTitle({ children, sub, back, action }: { children: ReactNode; sub?: ReactNode; back?: string; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div className="min-w-0">
        {back && (
          <Link to={back} className="hud-label mb-1 inline-block hover:text-white">
            ‹ Back
          </Link>
        )}
        <h1 className="hud-title truncate text-xl">{children}</h1>
        {sub && <p className="mt-0.5 text-sm text-silver-dim">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

export function Button({ variant = 'primary', busy, children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger'; busy?: boolean }) {
  return (
    <button type="button" {...rest} disabled={rest.disabled || busy} className={cx(variant === 'primary' ? 'btn-primary' : variant === 'danger' ? 'btn-danger' : 'btn-ghost', className)}>
      {busy && <Spinner small />}
      {children}
    </button>
  );
}

export function Field({ label, hint, children, error }: { label: string; hint?: string; children: ReactNode; error?: string }) {
  return (
    <label className="block space-y-1.5">
      <span className="hud-label block">{label}</span>
      {children}
      {hint && !error && <span className="block text-xs text-silver-dim">{hint}</span>}
      {error && <span className="block text-xs text-apex-light">{error}</span>}
    </label>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex w-full items-center justify-between gap-3 py-1.5 text-left">
      <span className="text-sm">{label}</span>
      <span className={cx('relative h-6 w-11 shrink-0 rounded-full transition', checked ? 'bg-apex' : 'bg-ink-600')}>
        <span className={cx('absolute top-0.5 h-5 w-5 rounded-full bg-white transition', checked ? 'left-[22px]' : 'left-0.5')} />
      </span>
    </button>
  );
}

export function Spinner({ small }: { small?: boolean }) {
  return <span aria-label="Loading" className={cx('inline-block animate-spin rounded-full border-2 border-silver-dim border-t-apex', small ? 'h-4 w-4' : 'h-6 w-6')} />;
}

export function Loading({ text = 'Loading…' }: { text?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-10 text-silver-dim">
      <Spinner /> {text}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-silver-dim">{children}</p>;
}

const BADGE: Record<string, string> = {
  red: 'bg-apex/20 text-apex-light',
  green: 'bg-ok/15 text-ok',
  amber: 'bg-warn/15 text-warn',
  gray: 'bg-ink-700 text-silver',
  blue: 'bg-sky-500/15 text-sky-300'
};
export function Badge({ tone = 'gray', children }: { tone?: keyof typeof BADGE; children: ReactNode }) {
  return <span className={cx('chip', BADGE[tone])}>{children}</span>;
}

export function Tile({ to, onClick, icon, label, count, tone }: { to?: string; onClick?: () => void; icon: ReactNode; label: string; count?: number; tone?: 'red' | 'on' }) {
  const body = (
    <>
      <span className={cx('text-2xl', tone === 'red' && 'text-apex-light')}>{icon}</span>
      <span className="font-hud text-[12px] font-semibold uppercase tracking-wider">{label}</span>
      {!!count && <span className="absolute right-2 top-2 min-w-5 rounded-full bg-apex px-1.5 text-center text-xs font-bold">{count}</span>}
    </>
  );
  const cls = cx(
    'hud-panel relative flex aspect-square flex-col items-center justify-center gap-2 p-2 text-center transition active:scale-[0.97]',
    tone === 'red' && 'border-apex/60 bg-apex/10',
    tone === 'on' && 'border-ok/60 bg-ok/10'
  );
  return to ? (
    <Link to={to} className={cls}>
      {body}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      {body}
    </button>
  );
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="hud-panel safe-bottom max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-b-none p-5 sm:rounded-lg" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="hud-title text-lg">{title}</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="px-2 text-2xl leading-none text-silver-dim hover:text-white">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* ---------------------------------- toasts ---------------------------------- */
type Toast = { id: number; text: string; tone: 'ok' | 'bad' | 'info' };
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, text, tone }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), tone === 'bad' ? 6000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex flex-col items-center gap-2 px-4" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={cx('pointer-events-auto max-w-md rounded-md px-4 py-3 text-sm font-medium shadow-lg', t.tone === 'ok' ? 'bg-ok text-black' : t.tone === 'bad' ? 'bg-apex text-white' : 'bg-ink-700 text-white')}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/** Asks "are you sure?" with a required reason when needed. */
export function useConfirm() {
  const [state, setState] = useState<{ title: string; body: string; reason?: boolean; resolve: (v: string | null) => void } | null>(null);
  const [reason, setReason] = useState('');
  const ask = (title: string, body: string, opts: { reason?: boolean } = {}) =>
    new Promise<string | null>((resolve) => {
      setReason('');
      setState({ title, body, reason: opts.reason, resolve });
    });
  const close = (v: string | null) => {
    state?.resolve(v);
    setState(null);
  };
  const node = (
    <Modal open={!!state} onClose={() => close(null)} title={state?.title ?? ''}>
      <p className="mb-4 text-sm text-slate-300">{state?.body}</p>
      {state?.reason && (
        <Field label="Reason (required)">
          <input className="field" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        </Field>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" onClick={() => close(null)}>
          Cancel
        </Button>
        <Button variant="danger" disabled={state?.reason && reason.trim().length < 3} onClick={() => close(reason.trim() || 'ok')}>
          Confirm
        </Button>
      </div>
    </Modal>
  );
  return { ask, node };
}
