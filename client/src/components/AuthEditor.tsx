import { useState } from 'react';
import { Eye, EyeOff, LockKeyhole } from 'lucide-react';
import type { ProxyAuthConfig } from '../types';

export function AuthEditor({
  auth,
  decryptError,
  onChange,
}: {
  auth: ProxyAuthConfig;
  decryptError?: boolean;
  onChange: (next: ProxyAuthConfig) => void;
}) {
  const [revealSecret, setRevealSecret] = useState(false);

  function selectType(nextType: ProxyAuthConfig['type']) {
    setRevealSecret(false);
    if (nextType === 'none') onChange({ type: 'none' });
    else if (nextType === 'bearer') onChange({ type: 'bearer', token: '' });
    else if (nextType === 'basic') onChange({ type: 'basic', username: '', password: '' });
    else onChange({ type: 'api-key', headerName: 'X-API-Key', value: '' });
  }

  return (
    <div className="space-y-4 p-4">
      {decryptError && (
        <p role="alert" className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
          Saved auth credentials could not be decrypted with the current server key. Re-enter them and save again.
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-sm text-slate-200">
          <LockKeyhole size={15} className="text-sky-300" aria-hidden="true" />
          <span>Type</span>
          <select
            aria-label="Auth type"
            value={auth.type}
            onChange={(event) => selectType(event.target.value as ProxyAuthConfig['type'])}
            className="form-input !h-9 w-auto min-w-[160px] !py-0 text-sm"
          >
            <option value="none" className="bg-slate-900 text-slate-200">No Auth</option>
            <option value="bearer" className="bg-slate-900 text-slate-200">Bearer Token</option>
            <option value="basic" className="bg-slate-900 text-slate-200">Basic Auth</option>
            <option value="api-key" className="bg-slate-900 text-slate-200">API Key</option>
          </select>
        </label>
        {auth.type !== 'none' && (
          <button
            type="button"
            className="ghost-button !min-h-[30px] !text-xs"
            onClick={() => setRevealSecret((show) => !show)}
          >
            {revealSecret ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
            {revealSecret ? 'Hide' : 'Show'}
          </button>
        )}
      </div>

      {auth.type === 'none' && (
        <p className="text-sm text-slate-400">
          This request does not use structured auth credentials. Credentials configured here are encrypted at rest when saved.
        </p>
      )}

      {auth.type === 'bearer' && (
        <label className="block text-xs text-slate-300">
          Token
          <input
            type={revealSecret ? 'text' : 'password'}
            value={auth.token}
            onChange={(event) => onChange({ type: 'bearer', token: event.target.value })}
            placeholder="eyJ... or {{apiToken}}"
            spellCheck={false}
            autoComplete="off"
            className="form-input mt-1 !h-10 font-mono text-xs"
          />
        </label>
      )}

      {auth.type === 'basic' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs text-slate-300">
            Username
            <input
              type="text"
              value={auth.username}
              onChange={(event) => onChange({ ...auth, username: event.target.value })}
              placeholder="Username"
              spellCheck={false}
              autoComplete="off"
              className="form-input mt-1 !h-10 font-mono text-xs"
            />
          </label>
          <label className="block text-xs text-slate-300">
            Password
            <input
              type={revealSecret ? 'text' : 'password'}
              value={auth.password}
              onChange={(event) => onChange({ ...auth, password: event.target.value })}
              placeholder="Password or {{password}}"
              spellCheck={false}
              autoComplete="off"
              className="form-input mt-1 !h-10 font-mono text-xs"
            />
          </label>
        </div>
      )}

      {auth.type === 'api-key' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs text-slate-300">
            Header name
            <input
              type="text"
              value={auth.headerName}
              onChange={(event) => onChange({ ...auth, headerName: event.target.value })}
              placeholder="X-API-Key"
              spellCheck={false}
              autoComplete="off"
              className="form-input mt-1 !h-10 font-mono text-xs"
            />
          </label>
          <label className="block text-xs text-slate-300">
            Key value
            <input
              type={revealSecret ? 'text' : 'password'}
              value={auth.value}
              onChange={(event) => onChange({ ...auth, value: event.target.value })}
              placeholder="Secret value or {{apiKey}}"
              spellCheck={false}
              autoComplete="off"
              className="form-input mt-1 !h-10 font-mono text-xs"
            />
          </label>
        </div>
      )}
    </div>
  );
}
