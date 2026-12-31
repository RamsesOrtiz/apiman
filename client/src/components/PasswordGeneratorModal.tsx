import { useCallback, useId, useRef, useState } from 'react';
import { Check, Copy, KeyRound, RefreshCw, X } from 'lucide-react';
import {
  DEFAULT_PASSWORD_OPTIONS,
  generatePassword,
  passwordStrengthLabel,
  type PasswordOptions,
} from '../utils/passwordGenerator';
import { ModalFrame } from './Modal';

export function PasswordGeneratorModal({
  onUsePassword,
  onClose,
}: {
  onUsePassword?: (password: string) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const copyBtnRef = useRef<HTMLButtonElement>(null);
  const [options, setOptions] = useState<PasswordOptions>(DEFAULT_PASSWORD_OPTIONS);
  const [password, setPassword] = useState(() => generatePassword(DEFAULT_PASSWORD_OPTIONS));
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  const regenerate = useCallback((nextOpts: PasswordOptions) => {
    setCopied(false);
    try {
      setPassword(generatePassword(nextOpts));
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Select at least one character set.');
    }
  }, []);

  function updateOption<K extends keyof PasswordOptions>(key: K, value: PasswordOptions[K]) {
    const next = { ...options, [key]: value };
    const enabledCount = [next.uppercase, next.lowercase, next.digits, next.symbols].filter(Boolean).length;
    if (enabledCount === 0) {
      setError('At least one character set must remain selected.');
      return;
    }
    setOptions(next);
    regenerate(next);
  }

  async function copyPassword() {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setError('Could not copy password to clipboard.');
    }
  }

  const strength = passwordStrengthLabel(password, options);

  return (
    <ModalFrame
      open
      role="dialog"
      labelledBy={titleId}
      onClose={onClose}
      initialFocusRef={copyBtnRef}
      className="panel flex w-full max-w-md flex-col overflow-hidden shadow-2xl"
    >
      <header className="panel-heading flex h-12 shrink-0 items-center justify-between gap-2 px-4">
        <h2 id={titleId} className="inline-flex items-center gap-2 font-semibold text-slate-100">
          <KeyRound size={16} className="text-sky-300" aria-hidden="true" />
          Password Generator
        </h2>
        <button type="button" aria-label="Close password generator" onClick={onClose} className="icon-button">
          <X size={16} aria-hidden="true" />
        </button>
      </header>

      <div className="space-y-4 p-4 text-xs">
        <div className="rounded-lg border border-white/10 bg-[var(--surface-inset)] p-3">
          <p
            data-testid="generated-password"
            className="break-all font-mono text-sm font-semibold tracking-wide text-slate-100 select-all"
          >
            {password}
          </p>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200 ring-1 ring-emerald-400/30">
              {strength}
            </span>
            <span className="text-[11px] text-slate-400">CSPRNG · {password.length} chars</span>
          </div>
        </div>

        <label className="block space-y-1.5 text-slate-300">
          <span className="flex justify-between">
            <span>Length</span>
            <strong className="text-slate-100">{options.length}</strong>
          </span>
          <input
            type="range"
            min={12}
            max={64}
            value={options.length}
            aria-label="Password length"
            onChange={(e) => updateOption('length', Number(e.target.value))}
            className="w-full accent-sky-400"
          />
        </label>

        <fieldset className="grid grid-cols-2 gap-2">
          <legend className="mb-1 text-slate-400">Character sets</legend>
          {(
            [
              ['uppercase', 'Uppercase (A–Z)'],
              ['lowercase', 'Lowercase (a–z)'],
              ['digits', 'Digits (0–9)'],
              ['symbols', 'Symbols (!@#$)'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="inline-flex cursor-pointer items-center gap-2 rounded border border-white/10 bg-[var(--surface-inset)] px-2.5 py-1.5 text-slate-200">
              <input
                type="checkbox"
                checked={options[key]}
                onChange={(e) => updateOption(key, e.target.checked)}
                className="accent-sky-400"
              />
              {label}
            </label>
          ))}
        </fieldset>

        {error && <p role="alert" className="rounded border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-rose-100">{error}</p>}

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button type="button" onClick={() => regenerate(options)} className="secondary-button !min-h-[34px] text-xs">
            <RefreshCw size={13} aria-hidden="true" /> Regenerate
          </button>
          <button ref={copyBtnRef} type="button" onClick={() => void copyPassword()} className="secondary-button !min-h-[34px] text-xs">
            {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          {onUsePassword && (
            <button
              type="button"
              onClick={() => {
                onUsePassword(password);
                onClose();
              }}
              className="send-button inline-flex min-h-[34px] items-center rounded-lg px-3.5 text-xs font-semibold text-white"
            >
              Use password
            </button>
          )}
        </div>
      </div>
    </ModalFrame>
  );
}
