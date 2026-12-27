import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { CheckCircle2, Plus, Trash2, X } from 'lucide-react';
import { ModalFrame } from './Modal';

export type AssertionTarget = 'status' | 'timeMs' | 'header' | 'bodyContains' | 'jsonPath';
export type AssertionOperator =
  | 'eq'
  | 'neq'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'contains'
  | 'notContains'
  | 'exists';

export interface AssertionRuleDraft {
  id: string;
  target: AssertionTarget;
  property: string;
  operator: AssertionOperator;
  expected: string;
  enabled: boolean;
}

const UI_HEADERS = { 'X-Apiman-Client': 'local-ui' } as const;
const TARGET_OPTIONS: Array<{ value: AssertionTarget; label: string }> = [
  { value: 'status', label: 'Status code' },
  { value: 'timeMs', label: 'Time (ms)' },
  { value: 'header', label: 'Header' },
  { value: 'bodyContains', label: 'Body' },
  { value: 'jsonPath', label: 'JSON path' },
];
const OPERATOR_OPTIONS: Array<{ value: AssertionOperator; label: string }> = [
  { value: 'eq', label: 'equals' },
  { value: 'neq', label: 'not equals' },
  { value: 'gt', label: '>' },
  { value: 'gte', label: '>=' },
  { value: 'lt', label: '<' },
  { value: 'lte', label: '<=' },
  { value: 'contains', label: 'contains' },
  { value: 'notContains', label: 'not contains' },
  { value: 'exists', label: 'exists' },
];

export function AssertionsDialog({
  requestId,
  requestName,
  onClose,
}: {
  requestId: string;
  requestName: string;
  onClose: () => void;
}) {
  const titleId = useId();
  const addBtnRef = useRef<HTMLButtonElement>(null);
  const [rules, setRules] = useState<AssertionRuleDraft[]>([]);
  const [savedSnapshot, setSavedSnapshot] = useState('[]');
  const [maxAssertions, setMaxAssertions] = useState(20);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/requests/${encodeURIComponent(requestId)}/assertions`, {
        cache: 'no-store',
        headers: UI_HEADERS,
      });
      const data = (await res.json().catch(() => ({}))) as {
        items?: Array<{
          id: string;
          target: AssertionTarget;
          property: string | null;
          operator: AssertionOperator;
          expected: string | null;
          enabled: boolean;
        }>;
        maxAssertions?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? 'Could not load assertions.');
      setMaxAssertions(data.maxAssertions ?? 20);
      const loaded: AssertionRuleDraft[] = (data.items ?? []).map((r) => ({
        id: r.id,
        target: r.target,
        property: r.property ?? '',
        operator: r.operator,
        expected: r.expected ?? '',
        enabled: r.enabled,
      }));
      setRules(loaded);
      setSavedSnapshot(JSON.stringify(loaded));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load assertions.');
    } finally {
      setLoading(false);
    }
  }, [requestId]);

  useEffect(() => {
    void load();
  }, [load]);

  function addRule() {
    if (rules.length >= maxAssertions) return;
    setStatusMsg('');
    setRules((current) => [
      ...current,
      { id: crypto.randomUUID(), target: 'status', property: '', operator: 'eq', expected: '200', enabled: true },
    ]);
  }

  function updateRule(id: string, patch: Partial<AssertionRuleDraft>) {
    setStatusMsg('');
    setRules((current) => current.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  function removeRule(id: string) {
    setStatusMsg('');
    setRules((current) => current.filter((r) => r.id !== id));
  }

  async function save() {
    setSaving(true);
    setError('');
    setStatusMsg('');
    try {
      const res = await fetch(`/api/requests/${encodeURIComponent(requestId)}/assertions`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...UI_HEADERS },
        body: JSON.stringify({
          assertions: rules.map((r) => ({
            id: r.id,
            target: r.target,
            property: r.target === 'header' || r.target === 'jsonPath' ? r.property.trim() : null,
            operator: r.operator,
            expected: r.operator === 'exists' ? null : r.expected,
            enabled: r.enabled,
          })),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? 'Could not save assertions.');
      setSavedSnapshot(JSON.stringify(rules));
      setStatusMsg('Assertions saved.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save assertions.');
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
      initialFocusRef={addBtnRef}
      className="panel flex max-h-[min(84dvh,680px)] w-full max-w-3xl flex-col overflow-hidden shadow-2xl"
    >
      <header className="panel-heading flex h-12 shrink-0 items-center justify-between gap-2 px-4">
        <h2 id={titleId} className="inline-flex items-center gap-2 truncate font-semibold text-slate-100">
          <CheckCircle2 size={16} aria-hidden="true" className="text-emerald-300" />
          Assertions — <span className="truncate font-normal text-slate-300">{requestName}</span>
        </h2>
        <button type="button" aria-label="Close assertions dialog" onClick={onClose} className="icon-button">
          <X size={16} aria-hidden="true" />
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-slate-400">
            Declarative checks evaluated server-side in Runner and Load Test (zero code execution). {rules.length} / {maxAssertions} rules.
          </p>
          <button
            ref={addBtnRef}
            type="button"
            disabled={rules.length >= maxAssertions}
            onClick={addRule}
            className="secondary-button !min-h-[30px] !px-2.5 text-xs"
          >
            <Plus size={13} aria-hidden="true" /> Add rule
          </button>
        </div>

        {error && <p role="alert" className="rounded border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-rose-100">{error}</p>}
        {statusMsg && <p role="status" className="rounded border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-emerald-100">{statusMsg}</p>}

        {loading ? (
          <p className="py-8 text-center text-slate-400">Loading assertions…</p>
        ) : rules.length === 0 ? (
          <p className="rounded-lg border border-dashed border-white/10 py-8 text-center text-slate-400">
            No assertions yet. Click Add rule to validate status, latency, headers, or JSON fields.
          </p>
        ) : (
          <ul className="space-y-2">
            {rules.map((rule, idx) => {
              const needsProperty = rule.target === 'header' || rule.target === 'jsonPath';
              const needsExpected = rule.operator !== 'exists';
              return (
                <li key={rule.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-white/10 bg-[var(--surface-inset)] p-2">
                  <input
                    type="checkbox"
                    checked={rule.enabled}
                    onChange={(e) => updateRule(rule.id, { enabled: e.target.checked })}
                    aria-label={`Enable assertion ${idx + 1}`}
                    className="accent-emerald-400"
                  />
                  <select
                    aria-label={`Assertion ${idx + 1} target`}
                    value={rule.target}
                    onChange={(e) => updateRule(rule.id, { target: e.target.value as AssertionTarget })}
                    className="form-input !h-8 w-auto !py-0 text-xs"
                  >
                    {TARGET_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value} className="bg-slate-900">{o.label}</option>
                    ))}
                  </select>
                  {needsProperty && (
                    <input
                      type="text"
                      aria-label={`Assertion ${idx + 1} property`}
                      value={rule.property}
                      onChange={(e) => updateRule(rule.id, { property: e.target.value })}
                      placeholder={rule.target === 'header' ? 'content-type' : '$.data.ok'}
                      className="form-input !h-8 min-w-[120px] flex-1 px-2 font-mono text-xs"
                    />
                  )}
                  <select
                    aria-label={`Assertion ${idx + 1} operator`}
                    value={rule.operator}
                    onChange={(e) => updateRule(rule.id, { operator: e.target.value as AssertionOperator })}
                    className="form-input !h-8 w-auto !py-0 text-xs"
                  >
                    {OPERATOR_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value} className="bg-slate-900">{o.label}</option>
                    ))}
                  </select>
                  {needsExpected && (
                    <input
                      type="text"
                      aria-label={`Assertion ${idx + 1} expected`}
                      value={rule.expected}
                      onChange={(e) => updateRule(rule.id, { expected: e.target.value })}
                      placeholder="expected value"
                      className="form-input !h-8 min-w-[100px] flex-1 px-2 font-mono text-xs"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => removeRule(rule.id)}
                    aria-label={`Remove assertion ${idx + 1}`}
                    className="rounded p-1 text-slate-400 hover:bg-rose-400/10 hover:text-rose-200"
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <footer className="flex shrink-0 justify-end gap-2 border-t border-white/[0.08] px-4 py-2.5">
        <button type="button" className="secondary-button !min-h-[34px] text-xs" onClick={onClose}>Close</button>
        <button
          type="button"
          disabled={saving || loading || JSON.stringify(rules) === savedSnapshot}
          onClick={() => void save()}
          className="send-button inline-flex min-h-[34px] items-center rounded-lg px-4 text-xs font-semibold text-white disabled:!cursor-not-allowed disabled:opacity-45"
        >
          {saving ? 'Saving…' : 'Save Assertions'}
        </button>
      </footer>
    </ModalFrame>
  );
}
