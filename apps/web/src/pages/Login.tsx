// Sign in: officers use company code + Employee ID + PIN; managers and clients use email + password.
import { sendPasswordResetEmail, signInWithCustomToken, signInWithEmailAndPassword } from 'firebase/auth';
import { useState } from 'react';
import { Button, Field, useToast } from '../components/ui';
import { call, errorText } from '../lib/api';
import { auth } from '../lib/firebase';
import { deviceId } from '../lib/ids';

const remember = (k: string, v?: string) => {
  try {
    if (v === undefined) return localStorage.getItem(k) ?? '';
    localStorage.setItem(k, v);
  } catch {
    /* private mode */
  }
  return '';
};

export function Login() {
  const toast = useToast();
  const [mode, setMode] = useState<'pin' | 'email'>(() => (remember('awd_login_mode') === 'email' ? 'email' : 'pin'));
  const [company, setCompany] = useState(() => remember('awd_company') || import.meta.env.VITE_DEFAULT_COMPANY_CODE || '');
  const [emp, setEmp] = useState(() => remember('awd_emp'));
  const [pin, setPin] = useState('');
  const [email, setEmail] = useState(() => remember('awd_email'));
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const switchMode = (m: 'pin' | 'email') => {
    setMode(m);
    setError('');
    remember('awd_login_mode', m);
  };

  async function pinSignIn() {
    setBusy(true);
    setError('');
    try {
      const { token } = await call('pinSignIn', { companyCode: company.trim(), employeeId: emp.trim(), pin, deviceId: deviceId() });
      remember('awd_company', company.trim().toUpperCase());
      remember('awd_emp', emp.trim().toUpperCase());
      await signInWithCustomToken(auth, token);
    } catch (e) {
      setError(errorText(e));
      setPin('');
    } finally {
      setBusy(false);
    }
  }

  async function emailSignIn() {
    setBusy(true);
    setError('');
    try {
      remember('awd_email', email.trim());
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function forgot() {
    if (!email.trim()) return setError('Type your email first, then tap "Forgot password".');
    try {
      await sendPasswordResetEmail(auth, email.trim());
      toast('Check your email for a reset link.', 'ok');
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <div className="safe-top flex min-h-full flex-col items-center justify-center px-5 py-10">
      <img src="/logo.png" alt="Apex Secured Solutions" className="mb-4 h-24 w-24 object-contain" />
      <h1 className="hud-title text-2xl">Apex Watch Dogs</h1>
      <p className="hud-label mb-8 mt-1">Apex Secured Solutions</p>

      <div className="hud-panel w-full max-w-sm p-5">
        <div className="mb-5 grid grid-cols-2 gap-1 rounded-md bg-ink-950 p-1">
          {(['pin', 'email'] as const).map((m) => (
            <button key={m} type="button" onClick={() => switchMode(m)} className={`rounded py-2 font-hud text-xs font-semibold uppercase tracking-wider ${mode === m ? 'bg-apex text-white' : 'text-silver-dim'}`}>
              {m === 'pin' ? 'Officer PIN' : 'Email'}
            </button>
          ))}
        </div>

        {mode === 'pin' ? (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void pinSignIn();
            }}
          >
            <Field label="Company code">
              <input className="field uppercase" value={company} onChange={(e) => setCompany(e.target.value)} autoCapitalize="characters" autoComplete="organization" required />
            </Field>
            <Field label="Employee ID">
              <input className="field uppercase" value={emp} onChange={(e) => setEmp(e.target.value)} autoCapitalize="characters" autoComplete="username" required />
            </Field>
            <Field label="PIN">
              <input className="field text-center text-2xl tracking-[0.6em]" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} autoComplete="current-password" placeholder="••••••" required />
            </Field>
            {error && <p className="rounded bg-apex/15 px-3 py-2 text-sm text-apex-light">{error}</p>}
            <Button type="submit" className="w-full py-3" busy={busy} disabled={pin.length !== 6}>
              Sign in
            </Button>
          </form>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void emailSignIn();
            }}
          >
            <Field label="Email">
              <input className="field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
            </Field>
            <Field label="Password">
              <input className="field" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
            </Field>
            {error && <p className="rounded bg-apex/15 px-3 py-2 text-sm text-apex-light">{error}</p>}
            <Button type="submit" className="w-full py-3" busy={busy}>
              Sign in
            </Button>
            <button type="button" onClick={forgot} className="w-full text-center text-sm text-silver-dim underline">
              Forgot password?
            </button>
          </form>
        )}
      </div>
      <a href="/privacy.html" className="mt-6 text-xs text-silver-dim underline">
        Privacy policy
      </a>
    </div>
  );
}
