import { useState, type FormEvent } from 'react';
import { ArrowLeft, KeyRound, LockKeyhole, ShieldCheck, UserPlus } from 'lucide-react';

type AuthMode = 'signin' | 'register' | 'forgot';

const UI_HEADERS = { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' } as const;

export function LoginScreen({
  username,
  password,
  error,
  busy,
  rateLimited,
  onUsernameChange,
  onPasswordChange,
  onSubmit,
}: {
  username: string;
  password: string;
  error: string;
  busy: boolean;
  rateLimited: boolean;
  onUsernameChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const [mode, setMode] = useState<AuthMode>('signin');

  // Registration request state (no password collected)
  const [regUsername, setRegUsername] = useState('');
  const [regDisplayName, setRegDisplayName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');

  // Forgot password state
  const [forgotUsername, setForgotUsername] = useState('');
  const [forgotEmail, setForgotEmail] = useState('');

  const [auxBusy, setAuxBusy] = useState(false);
  const [auxError, setAuxError] = useState('');
  const [auxSuccess, setAuxSuccess] = useState('');

  function switchMode(next: AuthMode) {
    setMode(next);
    setAuxError('');
    setAuxSuccess('');
  }

  async function submitRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (auxBusy) return;
    setAuxBusy(true);
    setAuxError('');
    setAuxSuccess('');
    try {
      const res = await fetch('/api/auth/register-request', {
        method: 'POST',
        headers: UI_HEADERS,
        body: JSON.stringify({
          username: regUsername.trim(),
          displayName: regDisplayName.trim(),
          email: regEmail.trim(),
          phone: regPhone.trim() || undefined,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) throw new Error(payload.error ?? 'Could not submit registration request.');
      setAuxSuccess(payload.message ?? 'Your registration request has been submitted for administrator review.');
      setRegUsername('');
      setRegDisplayName('');
      setRegEmail('');
      setRegPhone('');
    } catch (cause) {
      setAuxError(cause instanceof Error ? cause.message : 'Could not submit registration request.');
    } finally {
      setAuxBusy(false);
    }
  }

  async function submitForgot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (auxBusy) return;
    setAuxBusy(true);
    setAuxError('');
    setAuxSuccess('');
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: UI_HEADERS,
        body: JSON.stringify({
          username: forgotUsername.trim(),
          email: forgotEmail.trim(),
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) throw new Error(payload.error ?? 'Could not submit password reset request.');
      setAuxSuccess(payload.message ?? 'If the account exists, an administrator has been notified.');
      setForgotUsername('');
      setForgotEmail('');
    } catch (cause) {
      setAuxError(cause instanceof Error ? cause.message : 'Could not submit password reset request.');
    } finally {
      setAuxBusy(false);
    }
  }

  return (
    <main data-theme="dark" className="app-shell grid min-h-dvh place-items-center px-4 py-10">
      <section className="panel w-full max-w-[410px] p-6 sm:p-8">
        <div className="mb-7 flex flex-col items-center text-center">
          <img src="/APIman.png" alt="APIman logo" className="mb-3 h-24 w-auto object-contain drop-shadow-[0_4px_16px_rgba(45,212,191,0.18)]" />
          <p className="text-xl font-bold tracking-tight text-slate-100">APIman</p>
          <p className="mt-0.5 text-[11px] font-medium uppercase tracking-[0.14em] text-slate-400">Fast &amp; reliable API client</p>
        </div>

        {mode === 'signin' && (
          <>
            <div className="mb-6">
              <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-sky-300"><LockKeyhole size={14} aria-hidden="true" /> Private workspace</div>
              <h1 className="text-xl font-semibold tracking-tight text-slate-100">Sign in to continue</h1>
              <p className="mt-2 text-sm leading-6 text-slate-400">Sign in with your APIman account.</p>
            </div>
            <form onSubmit={onSubmit}>
              <label className="mb-4 block text-sm text-slate-300">Username<input autoComplete="username" autoFocus value={username} onChange={(event) => onUsernameChange(event.target.value)} className="form-input mt-1.5" placeholder="Proxy username" required /></label>
              <label className="block text-sm text-slate-300">Password<input autoComplete="current-password" type="password" value={password} onChange={(event) => onPasswordChange(event.target.value)} className="form-input mt-1.5" placeholder="Proxy password" required /></label>
              {error && <div role="alert" className="mt-4 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2.5 text-sm leading-5 text-rose-100">{error}</div>}
              <button type="submit" disabled={busy || rateLimited} title={rateLimited ? 'Too many sign-in attempts for this username. Change username or try again later.' : undefined} className="send-button mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-lg text-sm font-semibold text-white disabled:!cursor-not-allowed">
                {busy ? <span className="spinner" aria-hidden="true" /> : <ShieldCheck size={18} aria-hidden="true" />}{busy ? 'Signing in…' : 'Sign in'}
              </button>
            </form>
            <div className="mt-4 flex items-center justify-between text-xs">
              <button type="button" onClick={() => switchMode('register')} className="font-medium text-sky-300 hover:text-sky-200 hover:underline">
                Register
              </button>
              <button type="button" onClick={() => switchMode('forgot')} className="font-medium text-slate-300 hover:text-slate-100 hover:underline">
                Forgot Password?
              </button>
            </div>
          </>
        )}

        {mode === 'register' && (
          <>
            <div className="mb-5">
              <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-sky-300"><UserPlus size={14} aria-hidden="true" /> Account request</div>
              <h1 className="text-xl font-semibold tracking-tight text-slate-100">Request an account</h1>
              <p className="mt-1.5 text-sm leading-6 text-slate-400">An administrator will review your details and assign your password.</p>
            </div>
            <form onSubmit={(e) => void submitRegister(e)} className="space-y-3">
              <label className="block text-sm text-slate-300">Username<input autoFocus value={regUsername} onChange={(e) => setRegUsername(e.target.value)} className="form-input mt-1" placeholder="jdoe" required maxLength={64} /></label>
              <label className="block text-sm text-slate-300">Display name<input value={regDisplayName} onChange={(e) => setRegDisplayName(e.target.value)} className="form-input mt-1" placeholder="Jane Doe" required maxLength={80} /></label>
              <label className="block text-sm text-slate-300">Email<input type="email" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} className="form-input mt-1" placeholder="jane@example.com" required maxLength={254} /></label>
              <label className="block text-sm text-slate-300">Phone <span className="text-xs text-slate-400">(optional)</span><input type="tel" value={regPhone} onChange={(e) => setRegPhone(e.target.value)} className="form-input mt-1" placeholder="+1 555 0100" maxLength={40} /></label>
              {auxError && <div role="alert" className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs leading-5 text-rose-100">{auxError}</div>}
              {auxSuccess && <div role="status" className="rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs leading-5 text-emerald-100">{auxSuccess}</div>}
              <button type="submit" disabled={auxBusy} className="send-button mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-lg text-sm font-semibold text-white disabled:opacity-50">
                {auxBusy ? <span className="spinner" aria-hidden="true" /> : <UserPlus size={16} aria-hidden="true" />}
                {auxBusy ? 'Submitting…' : 'Submit Registration Request'}
              </button>
            </form>
            <button type="button" onClick={() => switchMode('signin')} className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-slate-100">
              <ArrowLeft size={13} aria-hidden="true" /> Back to Sign in
            </button>
          </>
        )}

        {mode === 'forgot' && (
          <>
            <div className="mb-5">
              <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-amber-300"><KeyRound size={14} aria-hidden="true" /> Password recovery</div>
              <h1 className="text-xl font-semibold tracking-tight text-slate-100">Forgot password?</h1>
              <p className="mt-1.5 text-sm leading-6 text-slate-400">Notify an administrator to verify your account and issue a new password.</p>
            </div>
            <form onSubmit={(e) => void submitForgot(e)} className="space-y-3">
              <label className="block text-sm text-slate-300">Username<input autoFocus value={forgotUsername} onChange={(e) => setForgotUsername(e.target.value)} className="form-input mt-1" placeholder="jdoe" required maxLength={64} /></label>
              <label className="block text-sm text-slate-300">Email<input type="email" value={forgotEmail} onChange={(e) => setForgotEmail(e.target.value)} className="form-input mt-1" placeholder="jane@example.com" required maxLength={254} /></label>
              {auxError && <div role="alert" className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs leading-5 text-rose-100">{auxError}</div>}
              {auxSuccess && <div role="status" className="rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs leading-5 text-emerald-100">{auxSuccess}</div>}
              <button type="submit" disabled={auxBusy || !forgotUsername.trim() || !forgotEmail.trim()} className="send-button mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-lg text-sm font-semibold text-white disabled:opacity-50">
                {auxBusy ? <span className="spinner" aria-hidden="true" /> : <KeyRound size={16} aria-hidden="true" />}
                {auxBusy ? 'Submitting…' : 'Request Password Reset'}
              </button>
            </form>
            <button type="button" onClick={() => switchMode('signin')} className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-slate-100">
              <ArrowLeft size={13} aria-hidden="true" /> Back to Sign in
            </button>
          </>
        )}

        <div className="mt-5 flex items-start gap-2 border-t border-white/[0.08] pt-4 text-xs leading-5 text-slate-400"><ShieldCheck size={16} className="mt-0.5 shrink-0 text-emerald-300" aria-hidden="true" />Your sign-in uses a secure session cookie stored by the local server.</div>
      </section>
    </main>
  );
}
