import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { LockKeyhole, X } from 'lucide-react';

export function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  const currentInputRef = useRef<HTMLInputElement>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = window.requestAnimationFrame(() => {
      currentInputRef.current?.focus();
    });
    return () => {
      window.cancelAnimationFrame(frame);
      if (previousFocus && previousFocus.isConnected) {
        previousFocus.focus();
      }
    };
  }, []);

  function clearFields() {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
  }

  function handleClose() {
    if (busy) return;
    clearFields();
    onClose();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setSuccess('');

    if (!currentPassword) {
      setError('Current password is required.');
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 256) {
      setError('New password must be 8–256 characters.');
      return;
    }
    if (newPassword === currentPassword) {
      setError('New password must be different from the current password.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }

    setBusy(true);
    try {
      const result = await fetch('/api/account/password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Apiman-Client': 'local-ui',
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const payload = (await result.json()) as { ok?: boolean; error?: string };
      if (!result.ok) {
        throw new Error(payload.error ?? 'Could not update password.');
      }
      clearFields();
      setSuccess('Password updated. Other sessions have been signed out.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update password.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/65 p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) handleClose();
      }}
    >
      <section role="dialog" aria-modal="true" aria-labelledby={titleId} className="panel w-full max-w-sm shadow-2xl">
        <header className="panel-heading flex items-center justify-between gap-2 px-4 py-3">
          <h2 id={titleId} className="inline-flex items-center gap-2 text-sm font-semibold text-slate-100">
            <LockKeyhole size={15} aria-hidden="true" className="text-sky-300" />
            Change password
          </h2>
          <button
            type="button"
            aria-label="Close change password dialog"
            disabled={busy}
            onClick={handleClose}
            className="icon-button -mr-1.5 !h-8 !w-8"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <form onSubmit={(event) => void handleSubmit(event)} className="space-y-3 px-4 py-4">
          <label className="block text-xs text-slate-300">
            Current password
            <input
              ref={currentInputRef}
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => { setCurrentPassword(event.target.value); setError(''); setSuccess(''); }}
              className="form-input mt-1 !h-10"
              required
            />
          </label>
          <label className="block text-xs text-slate-300">
            New password
            <input
              type="password"
              autoComplete="new-password"
              minLength={8}
              maxLength={256}
              value={newPassword}
              onChange={(event) => { setNewPassword(event.target.value); setError(''); setSuccess(''); }}
              className="form-input mt-1 !h-10"
              required
            />
          </label>
          <label className="block text-xs text-slate-300">
            Confirm new password
            <input
              type="password"
              autoComplete="new-password"
              minLength={8}
              maxLength={256}
              value={confirmPassword}
              onChange={(event) => { setConfirmPassword(event.target.value); setError(''); setSuccess(''); }}
              className="form-input mt-1 !h-10"
              required
            />
          </label>
          {error && (
            <p role="alert" className="rounded border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
              {error}
            </p>
          )}
          {success && (
            <p role="status" className="rounded border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100">
              {success}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button type="button" disabled={busy} onClick={handleClose} className="secondary-button min-w-[84px]">
              {success ? 'Close' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="send-button inline-flex min-h-[36px] min-w-[128px] items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-white"
            >
              {busy ? <span className="spinner" aria-hidden="true" /> : null}
              {busy ? 'Updating…' : 'Update password'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
