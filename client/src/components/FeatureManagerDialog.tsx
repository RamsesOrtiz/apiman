import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ListOrdered, RotateCcw, Save, X } from 'lucide-react';
import type { FeatureDescriptor, FeatureKey } from '../types';
import { ModalFrame } from './Modal';

const UI_HEADERS = { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' } as const;

interface FeatureSettingItem {
  key: FeatureKey;
  sortOrder: number;
  globallyEnabled: boolean;
}

function swapOrder(list: FeatureKey[], fromIdx: number, toIdx: number): FeatureKey[] {
  if (toIdx < 0 || toIdx >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(fromIdx, 1);
  if (item === undefined) return list;
  next.splice(toIdx, 0, item);
  return next;
}

function sameOrder(a: readonly FeatureKey[], b: readonly FeatureKey[]): boolean {
  return a.length === b.length && a.every((key, idx) => key === b[idx]);
}

function sameFlags(
  order: readonly FeatureKey[],
  a: Partial<Record<FeatureKey, boolean>>,
  b: Partial<Record<FeatureKey, boolean>>,
): boolean {
  return order.every((key) => (a[key] ?? true) === (b[key] ?? true));
}

export function FeatureManagerDialog({
  catalog,
  onOrderSaved,
  onClose,
}: {
  catalog: FeatureDescriptor[];
  onOrderSaved: (nextOrder: FeatureKey[]) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const [savedOrder, setSavedOrder] = useState<FeatureKey[]>([]);
  const [draftOrder, setDraftOrder] = useState<FeatureKey[]>([]);
  const [savedFlags, setSavedFlags] = useState<Partial<Record<FeatureKey, boolean>>>({});
  const [draftFlags, setDraftFlags] = useState<Partial<Record<FeatureKey, boolean>>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  const loadOrder = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/feature-order', { cache: 'no-store', headers: { 'X-Apiman-Client': 'local-ui' } });
      if (!res.ok) throw new Error('Could not load feature settings.');
      const data = (await res.json()) as { order: FeatureKey[]; settings?: FeatureSettingItem[] };
      const flags: Partial<Record<FeatureKey, boolean>> = {};
      if (Array.isArray(data.settings)) {
        for (const row of data.settings) flags[row.key] = row.globallyEnabled;
      } else {
        for (const key of data.order) flags[key] = true;
      }
      setSavedOrder(data.order);
      setDraftOrder(data.order);
      setSavedFlags(flags);
      setDraftFlags(flags);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load feature settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  const byKey = new Map(catalog.map((item) => [item.key, item]));
  const dirty = !sameOrder(savedOrder, draftOrder) || !sameFlags(draftOrder, savedFlags, draftFlags);
  const enabledCount = draftOrder.filter((key) => draftFlags[key] ?? true).length;

  function toggleGlobal(key: FeatureKey) {
    setStatus('');
    setError('');
    setDraftFlags((curr) => {
      const isEnabled = curr[key] ?? true;
      if (isEnabled && enabledCount <= 1) {
        setError('At least one feature must remain enabled for user profiles.');
        return curr;
      }
      return { ...curr, [key]: !isEnabled };
    });
  }

  async function saveSettings() {
    if (!dirty || saving) return;
    setSaving(true);
    setError('');
    setStatus('');
    try {
      const res = await fetch('/api/admin/feature-order', {
        method: 'PUT',
        headers: UI_HEADERS,
        body: JSON.stringify({ order: draftOrder, globallyEnabled: draftFlags }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        order?: FeatureKey[];
        settings?: FeatureSettingItem[];
        error?: string;
      };
      if (!res.ok || !data.order) throw new Error(data.error ?? 'Could not save feature settings.');
      const nextFlags: Partial<Record<FeatureKey, boolean>> = {};
      if (Array.isArray(data.settings)) {
        for (const row of data.settings) nextFlags[row.key] = row.globallyEnabled;
      }
      setSavedOrder(data.order);
      setDraftOrder(data.order);
      setSavedFlags(nextFlags);
      setDraftFlags(nextFlags);
      setStatus('Feature settings saved.');
      onOrderSaved(data.order);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save feature settings.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalFrame
      open
      role="dialog"
      labelledBy={titleId}
      onClose={onClose}
      initialFocusRef={closeBtnRef}
      className="panel flex max-h-[min(85dvh,680px)] w-full max-w-2xl flex-col overflow-hidden shadow-2xl"
    >
      <header className="panel-heading flex h-12 shrink-0 items-center justify-between gap-2 px-4">
        <h2 id={titleId} className="inline-flex items-center gap-2 font-semibold text-slate-100">
          <ListOrdered size={16} className="text-sky-300" aria-hidden="true" />
          Feature Manager
        </h2>
        <button ref={closeBtnRef} type="button" aria-label="Close feature manager" className="icon-button" onClick={onClose}>
          <X size={16} aria-hidden="true" />
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-xs">
        <p className="text-slate-400">
          Reorder top navigation tabs and globally enable or disable features for <strong>user profiles</strong> (administrators always retain full access). Enabled by default.
        </p>

        {error && <p role="alert" className="rounded border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-rose-100">{error}</p>}
        {status && <p role="status" className="rounded border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-emerald-100">{status}</p>}

        {loading ? (
          <p className="py-6 text-center text-slate-400">Loading feature settings…</p>
        ) : (
          <ol className="space-y-1.5" aria-label="Feature tab order">
            {draftOrder.map((key, idx) => {
              const desc = byKey.get(key);
              const label = desc?.label ?? key;
              const isEnabled = draftFlags[key] ?? true;
              return (
                <li
                  key={key}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-[var(--surface-inset)] px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-slate-100">
                      <span className="mr-2 text-[11px] font-normal text-slate-500">{idx + 1}.</span>
                      {label}
                      {!isEnabled && (
                        <span className="ml-2 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-200 ring-1 ring-rose-400/30">
                          Off for users
                        </span>
                      )}
                    </p>
                    {desc?.description && <p className="mt-0.5 truncate text-[11px] text-slate-400">{desc.description}</p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
                      <input
                        type="checkbox"
                        checked={isEnabled}
                        disabled={saving}
                        aria-label={`Enable ${label} for user profiles`}
                        onChange={() => toggleGlobal(key)}
                        className="accent-emerald-400"
                      />
                      <span>{isEnabled ? 'On' : 'Off'}</span>
                    </label>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0 || saving}
                        aria-label={`Move ${label} up`}
                        onClick={() => { setStatus(''); setDraftOrder((curr) => swapOrder(curr, idx, idx - 1)); }}
                        className="secondary-button !min-h-[28px] !px-2 text-xs disabled:opacity-35"
                      >
                        <ArrowUp size={13} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === draftOrder.length - 1 || saving}
                        aria-label={`Move ${label} down`}
                        onClick={() => { setStatus(''); setDraftOrder((curr) => swapOrder(curr, idx, idx + 1)); }}
                        className="secondary-button !min-h-[28px] !px-2 text-xs disabled:opacity-35"
                      >
                        <ArrowDown size={13} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>

      <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-white/[0.08] px-4 py-3">
        <button
          type="button"
          disabled={!dirty || saving}
          onClick={() => { setDraftOrder(savedOrder); setDraftFlags(savedFlags); setStatus(''); setError(''); }}
          className="secondary-button !min-h-[34px] text-xs disabled:opacity-45"
        >
          <RotateCcw size={13} aria-hidden="true" /> Reset
        </button>
        <button
          type="button"
          disabled={!dirty || saving}
          onClick={() => void saveSettings()}
          className="send-button inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-white disabled:!cursor-not-allowed disabled:opacity-45"
        >
          <Save size={13} aria-hidden="true" /> {saving ? 'Saving…' : 'Save'}
        </button>
      </footer>
    </ModalFrame>
  );
}
