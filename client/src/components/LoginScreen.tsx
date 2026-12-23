import type { FormEvent } from 'react';
import { LockKeyhole, ShieldCheck } from 'lucide-react';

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
  return (
    <main className="app-shell grid min-h-dvh place-items-center px-4 py-10">
      <section className="panel w-full max-w-[410px] p-6 sm:p-8">
        <div className="mb-7 flex flex-col items-center text-center">
          <img src="/APIman.png" alt="APIman logo" className="mb-3 h-24 w-auto object-contain drop-shadow-[0_4px_16px_rgba(45,212,191,0.18)]" />
          <p className="text-xl font-bold tracking-tight text-slate-100">APIman</p>
          <p className="mt-0.5 text-[11px] font-medium uppercase tracking-[0.14em] text-slate-400">Fast &amp; reliable API client</p>
        </div>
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
        <div className="mt-5 flex items-start gap-2 border-t border-white/[0.08] pt-4 text-xs leading-5 text-slate-400"><ShieldCheck size={16} className="mt-0.5 shrink-0 text-emerald-300" aria-hidden="true" />Your sign-in uses a secure session cookie stored by the local server.</div>
      </section>
    </main>
  );
}
