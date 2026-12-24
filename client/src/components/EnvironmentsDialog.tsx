import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Copy, LockKeyhole, Plus, Trash2, X } from 'lucide-react';
import type { EnvironmentSummary, EnvironmentVariable } from '../types';
import { ConfirmModal, ModalFrame } from './Modal';
import { IconButton } from './ui';

function buildVariablesFingerprint(rows: EnvironmentVariable[]): string {
  return JSON.stringify(
    rows.map((row) => [row.key.trim(), row.value, row.isSecret, row.enabled, Boolean(row.keepExisting)]),
  );
}

export function EnvironmentsDialog({
  onChanged,
  onClose,
}: {
  onChanged: () => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const newNameRef = useRef<HTMLInputElement>(null);
  const [environments, setEnvironments] = useState<EnvironmentSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [variables, setVariables] = useState<EnvironmentVariable[]>([]);
  const [savedVariablesSnapshot, setSavedVariablesSnapshot] = useState('[]');
  const [newName, setNewName] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<EnvironmentSummary | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const loadList = useCallback(async (preferredId?: string | null) => {
    let rows: EnvironmentSummary[];
    try {
      const res = await fetch('/api/environments', { cache: 'no-store', headers: { 'X-Apiman-Client': 'local-ui' } });
      if (!res.ok) { setError('Could not load environments.'); return; }
      rows = (await res.json()) as EnvironmentSummary[];
    } catch {
      setError('Could not load environments.');
      return;
    }
    setEnvironments(rows);
    const next = preferredId && rows.some((r) => r.id === preferredId)
      ? preferredId
      : (rows.find((r) => r.isActive === 1)?.id ?? rows[0]?.id ?? null);
    setSelectedId(next);
  }, []);

  const loadVariables = useCallback(async (envId: string) => {
    let payload: { variables?: EnvironmentVariable[] };
    try {
      const res = await fetch(`/api/environments/${encodeURIComponent(envId)}`, { cache: 'no-store', headers: { 'X-Apiman-Client': 'local-ui' } });
      if (!res.ok) { setError('Could not load environment variables.'); return; }
      payload = (await res.json()) as { variables?: EnvironmentVariable[] };
    } catch {
      setError('Could not load environment variables.');
      return;
    }
    const loaded = (payload.variables ?? []).map((v) => ({
      ...v,
      keepExisting: v.isSecret && Boolean(v.hasValue),
    }));
    setVariables(loaded);
    setSavedVariablesSnapshot(buildVariablesFingerprint(loaded));
  }, []);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (selectedId) void loadVariables(selectedId);
    else {
      setVariables([]);
      setSavedVariablesSnapshot('[]');
    }
  }, [selectedId, loadVariables]);

  async function createEnvironment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    setError(''); setStatus('');
    try {
      const res = await fetch('/api/environments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' },
        body: JSON.stringify({ name: trimmed }),
      });
      if (!res.ok) { setError('Could not create environment.'); return; }
      const created = (await res.json()) as EnvironmentSummary;
      setNewName('');
      await loadList(created.id);
      onChanged();
    } catch {
      setError('Could not create environment.');
    }
  }

  const hasVariableChanges = selectedId !== null && buildVariablesFingerprint(variables) !== savedVariablesSnapshot;

  async function saveVariables() {
    if (!selectedId || busy || !hasVariableChanges) return;
    setBusy(true); setError(''); setStatus('');
    try {
      const res = await fetch(`/api/environments/${encodeURIComponent(selectedId)}/variables`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' },
        body: JSON.stringify({ variables }),
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error ?? 'Could not save variables.');
      }
      setStatus('Variables saved.');
      await loadList(selectedId);
      await loadVariables(selectedId);
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save variables.');
    } finally {
      setBusy(false);
    }
  }

  async function setActive(envId: string, active: boolean) {
    setError(''); setStatus('');
    try {
      const res = await fetch(`/api/environments/${encodeURIComponent(envId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' },
        body: JSON.stringify({ isActive: active }),
      });
      if (!res.ok) { setError('Could not update active environment.'); return; }
      await loadList(envId);
      onChanged();
    } catch {
      setError('Could not update active environment.');
    }
  }

  async function duplicateEnvironment(env: EnvironmentSummary) {
    setError(''); setStatus('');
    try {
      const res = await fetch(`/api/environments/${encodeURIComponent(env.id)}/duplicate`, {
        method: 'POST',
        headers: { 'X-Apiman-Client': 'local-ui' },
      });
      if (!res.ok) throw new Error('Could not duplicate environment.');
      const created = (await res.json()) as EnvironmentSummary;
      setStatus(`Duplicated "${env.name}" as "${created.name}". Secret values were cleared and must be re-entered.`);
      await loadList(created.id);
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not duplicate environment.');
    }
  }

  async function confirmDelete() {
    if (!pendingDelete || deleteBusy) return;
    const { id } = pendingDelete;
    setDeleteBusy(true); setError(''); setStatus('');
    try {
      const res = await fetch(`/api/environments/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'X-Apiman-Client': 'local-ui' },
      });
      if (!res.ok) throw new Error('Could not delete environment.');
      setPendingDelete(null);
      await loadList(selectedId === id ? null : selectedId);
      onChanged();
    } catch (cause) {
      setPendingDelete(null);
      setError(cause instanceof Error ? cause.message : 'Could not delete environment.');
    } finally {
      setDeleteBusy(false);
    }
  }

  function toggleSecret(id: string, isSecret: boolean) {
    // Keep what the user typed. A stored secret is never sent to the client, so its value stays empty;
    // re-marking it secret with an empty value keeps the stored ciphertext.
    setVariables((rows) => rows.map((r) => r.id === id
      ? { ...r, isSecret, keepExisting: isSecret && r.value === '' && Boolean(r.hasValue) }
      : r));
  }

  function addVariable() {
    setVariables((rows) => [
      ...rows,
      { id: crypto.randomUUID(), key: '', value: '', isSecret: false, enabled: true, keepExisting: false },
    ]);
  }

  const selectedEnv = environments.find((e) => e.id === selectedId) ?? null;

  return (
    <ModalFrame
      open
      role="dialog"
      labelledBy={titleId}
      onClose={onClose}
      initialFocusRef={newNameRef}
      className="panel flex max-h-[min(85dvh,760px)] w-full max-w-4xl flex-col overflow-hidden shadow-2xl"
    >
        <header className="panel-heading flex h-12 shrink-0 items-center justify-between gap-2 px-4">
          <h2 id={titleId} className="inline-flex items-center gap-2 font-semibold text-slate-100">
            <LockKeyhole size={15} className="text-sky-300" aria-hidden="true" />
            Environments
          </h2>
          <IconButton label="Close environments" onClick={onClose}><X size={16} /></IconButton>
        </header>

        {error && <p role="alert" className="mx-4 mt-3 rounded border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">{error}</p>}
        {status && <p role="status" className="mx-4 mt-3 rounded border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100">{status}</p>}

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)]">
          <aside className="flex flex-col border-b border-white/[0.08] p-3 md:border-b-0 md:border-r">
            <form onSubmit={(event) => void createEnvironment(event)} className="mb-3 flex gap-1.5">
              <label className="sr-only" htmlFor="new-env-name">New environment name</label>
              <input
                ref={newNameRef}
                id="new-env-name"
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                placeholder="New environment"
                maxLength={80}
                className="form-input !h-9 min-w-0 flex-1 text-xs"
              />
              <button type="submit" aria-label="Create environment" className="secondary-button !min-h-[36px] !px-2">
                <Plus size={15} aria-hidden="true" />
              </button>
            </form>
            <ul className="space-y-1 overflow-y-auto">
              {environments.map((env) => (
                <li key={env.id} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => { setSelectedId(env.id); setStatus(''); setError(''); }}
                    className={`flex min-w-0 flex-1 items-center justify-between rounded-md px-2.5 py-2 text-left text-xs ${selectedId === env.id ? 'bg-sky-500/15 text-white ring-1 ring-sky-400/30' : 'text-slate-300 hover:bg-white/[0.05]'}`}
                  >
                    <span className="truncate font-medium">{env.name}</span>
                    {env.isActive === 1 && <span className="ml-1 shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-200">Active</span>}
                  </button>
                  <button
                    type="button"
                    aria-label={`Duplicate environment ${env.name}`}
                    title="Duplicate environment (secrets are cleared)"
                    onClick={() => void duplicateEnvironment(env)}
                    className="rounded p-1.5 text-slate-400 hover:bg-white/[0.08] hover:text-slate-100"
                  >
                    <Copy size={13} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete environment ${env.name}`}
                    onClick={() => setPendingDelete(env)}
                    className="rounded p-1.5 text-slate-400 hover:bg-rose-400/10 hover:text-rose-200"
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            {environments.length === 0 && (
              <p className="py-4 text-center text-xs text-slate-500">No environments yet.</p>
            )}
          </aside>

          <div className="flex min-h-0 flex-col p-3">
            {selectedEnv ? (
              <>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">{selectedEnv.name}</h3>
                    <p className="text-[11px] text-slate-400">Reference variables with <code className="font-mono text-slate-300">{'{{varName}}'}</code>. Secret values are encrypted on the server.</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className="secondary-button !min-h-[32px] !px-2.5 text-xs"
                      onClick={() => void setActive(selectedEnv.id, selectedEnv.isActive !== 1)}
                    >
                      {selectedEnv.isActive === 1 ? 'Deactivate' : 'Set active'}
                    </button>
                    <button type="button" className="secondary-button !min-h-[32px] !px-2.5 text-xs" onClick={addVariable}>
                      <Plus size={13} aria-hidden="true" /> Add variable
                    </button>
                  </div>
                </div>

                <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
                  {variables.map((variable, index) => (
                    <div key={variable.id} className="grid grid-cols-[20px_minmax(0,1fr)_minmax(0,1.2fr)_auto_auto] items-center gap-2 rounded-lg border border-white/[0.08] bg-[var(--surface-inset)] p-2">
                      <input
                        type="checkbox"
                        checked={variable.enabled}
                        aria-label={`Enable variable ${variable.key || index + 1}`}
                        onChange={(event) => setVariables((rows) => rows.map((r) => r.id === variable.id ? { ...r, enabled: event.target.checked } : r))}
                        className="accent-sky-400"
                      />
                      <input
                        value={variable.key}
                        placeholder="variable_name"
                        aria-label={`Variable ${index + 1} key`}
                        onChange={(event) => setVariables((rows) => rows.map((r) => r.id === variable.id ? { ...r, key: event.target.value } : r))}
                        className="form-input !h-8 font-mono text-xs"
                        spellCheck={false}
                      />
                      <input
                        type={variable.isSecret ? 'password' : 'text'}
                        value={variable.value}
                        placeholder={variable.isSecret && variable.keepExisting ? '(stored encrypted — leave blank to keep)' : 'value'}
                        aria-label={`Variable ${index + 1} value`}
                        onChange={(event) => setVariables((rows) => rows.map((r) => r.id === variable.id ? { ...r, value: event.target.value, keepExisting: false } : r))}
                        className="form-input !h-8 font-mono text-xs"
                        spellCheck={false}
                        autoComplete="off"
                      />
                      <label className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap text-[11px] text-slate-300">
                        <input
                          type="checkbox"
                          checked={variable.isSecret}
                          onChange={(event) => toggleSecret(variable.id, event.target.checked)}
                          className="accent-amber-400"
                        />
                        Secret
                      </label>
                      <button
                        type="button"
                        aria-label={`Remove variable ${variable.key || index + 1}`}
                        onClick={() => setVariables((rows) => rows.filter((r) => r.id !== variable.id))}
                        className="rounded p-1 text-slate-400 hover:bg-rose-400/10 hover:text-rose-200"
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                  {variables.length === 0 && (
                    <p className="py-8 text-center text-xs text-slate-500">No variables yet. Click &ldquo;Add variable&rdquo; to create one.</p>
                  )}
                </div>

                <div className="mt-3 flex justify-end border-t border-white/[0.08] pt-3">
                  <button
                    type="button"
                    disabled={busy || !hasVariableChanges}
                    title={busy ? 'Saving variables…' : hasVariableChanges ? 'Save variables' : 'No unsaved changes'}
                    onClick={() => void saveVariables()}
                    className="send-button inline-flex min-h-[36px] items-center rounded-lg px-4 text-sm font-semibold text-white disabled:!cursor-not-allowed disabled:opacity-45"
                  >
                    {busy ? 'Saving…' : 'Save variables'}
                  </button>
                </div>
              </>
            ) : (
              <div className="grid flex-1 place-items-center text-sm text-slate-400">
                Create or select an environment to manage variables.
              </div>
            )}
          </div>
        </div>

      <ConfirmModal
        open={pendingDelete !== null}
        title="Delete environment?"
        description={pendingDelete ? `Delete "${pendingDelete.name}" and all its variables? This cannot be undone.` : ''}
        confirmLabel="Delete environment"
        tone="danger"
        busy={deleteBusy}
        onCancel={() => { if (!deleteBusy) setPendingDelete(null); }}
        onConfirm={() => void confirmDelete()}
      />
    </ModalFrame>
  );
}
