import { useCallback, useEffect, useMemo, useState } from 'react';
import { HeartPulse, Play, Plus, RefreshCw, Save, Trash2 } from 'lucide-react';
import type { HttpMethod } from '../types';
import { methodStyles } from '../utils/http';
import { ConfirmModal } from './Modal';

interface MonitorItem {
  id: string;
  savedRequestId: string;
  requestName: string;
  requestMethod: HttpMethod;
  requestUrl: string;
  environmentId: string | null;
  environmentName: string | null;
  name: string;
  intervalSec: number;
  isActive: boolean;
  lastStatus: number | null;
  lastTimeMs: number | null;
  lastOutcome: 'passed' | 'failed' | 'error' | null;
  lastCheckedAt: string | null;
  consecutiveFailures: number;
}

interface MonitorRun {
  id: string;
  monitorId: string;
  statusCode: number | null;
  timeMs: number;
  outcome: 'passed' | 'failed' | 'error';
  error: string | null;
  checkedAt: string;
}

interface RequestOption {
  id: string;
  name: string;
  method: HttpMethod;
  url: string;
}

interface EnvOption {
  id: string;
  name: string;
}

const UI_HEADERS = { 'X-Apiman-Client': 'local-ui' } as const;

function isMockUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const pathname = new URL(trimmed).pathname.toLowerCase();
    return pathname === '/api/mock' || pathname.startsWith('/api/mock/');
  } catch {
    return /\/api\/mock(?:\/|$|\?|#)/i.test(trimmed);
  }
}

function LatencySparkline({ runs }: { runs: MonitorRun[] }) {
  const ordered = [...runs].reverse();
  if (ordered.length === 0) {
    return (
      <div className="grid h-16 place-items-center rounded-lg border border-dashed border-white/10 text-[11px] text-slate-500">
        No checks recorded yet
      </div>
    );
  }
  const width = 320;
  const height = 56;
  const pad = 6;
  const maxMs = Math.max(20, ...ordered.map((r) => r.timeMs));
  const points = ordered
    .map((r, i) => {
      const x = ordered.length === 1 ? width / 2 : pad + (i / (ordered.length - 1)) * (width - pad * 2);
      const y = height - pad - (r.timeMs / maxMs) * (height - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg role="img" aria-label={`Latency sparkline for ${ordered.length} checks`} viewBox={`0 0 ${width} ${height}`} className="h-16 w-full rounded-lg border border-white/10 bg-[var(--surface-inset)]">
      <title>Monitor latency sparkline (max {maxMs} ms)</title>
      <polyline fill="none" stroke="rgba(56,189,248,0.9)" strokeWidth="2" points={points} />
      {ordered.map((r, i) => {
        const x = ordered.length === 1 ? width / 2 : pad + (i / (ordered.length - 1)) * (width - pad * 2);
        const y = height - pad - (r.timeMs / maxMs) * (height - pad * 2);
        return (
          <circle
            key={r.id}
            cx={x}
            cy={y}
            r="2.5"
            fill={r.outcome === 'passed' ? 'rgb(52,211,153)' : 'rgb(251,113,133)'}
          />
        );
      })}
    </svg>
  );
}

export function MonitorsView({ active }: { active: boolean }) {
  const [monitors, setMonitors] = useState<MonitorItem[]>([]);
  const [requests, setRequests] = useState<RequestOption[]>([]);
  const [environments, setEnvironments] = useState<EnvOption[]>([]);
  const [limit, setLimit] = useState(5);
  const [minIntervalSec, setMinIntervalSec] = useState(60);
  const [maxIntervalSec, setMaxIntervalSec] = useState(3600);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [runs, setRuns] = useState<MonitorRun[]>([]);
  const [loading, setLoading] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const [name, setName] = useState('');
  const [savedRequestId, setSavedRequestId] = useState('');
  const [environmentId, setEnvironmentId] = useState('');
  const [intervalSec, setIntervalSec] = useState(60);
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<MonitorItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const loadMonitors = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      const res = await fetch('/api/monitors', { cache: 'no-store', headers: UI_HEADERS });
      const data = (await res.json().catch(() => ({}))) as {
        items?: MonitorItem[];
        limit?: number;
        minIntervalSec?: number;
        maxIntervalSec?: number;
        requests?: RequestOption[];
        environments?: EnvOption[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? 'Could not load monitors.');
      setMonitors(data.items ?? []);
      setLimit(data.limit ?? 5);
      setMinIntervalSec(data.minIntervalSec ?? 60);
      setMaxIntervalSec(data.maxIntervalSec ?? 3600);
      setRequests(data.requests ?? []);
      setEnvironments(data.environments ?? []);
      if (!silent) {
        setSavedRequestId((curr) => curr || data.requests?.[0]?.id || '');
        setIntervalSec((curr) => Math.max(data.minIntervalSec ?? 60, curr));
      }
    } catch (cause) {
      if (!silent) setError(cause instanceof Error ? cause.message : 'Could not load monitors.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const loadRuns = useCallback(async (monitorId: string) => {
    try {
      const res = await fetch(`/api/monitors/${encodeURIComponent(monitorId)}/runs`, { cache: 'no-store', headers: UI_HEADERS });
      const data = (await res.json().catch(() => ({}))) as { items?: MonitorRun[] };
      if (res.ok) setRuns(data.items ?? []);
    } catch {
      /* ignore transient fetch errors */
    }
  }, []);

  useEffect(() => {
    if (active) void loadMonitors(false);
  }, [active, loadMonitors]);

  useEffect(() => {
    if (selectedId) void loadRuns(selectedId);
    else setRuns([]);
  }, [selectedId, loadRuns]);

  // Auto-refresh monitor list & Recent Checks every 10s while tab is visible (even when viewing another page).
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void loadMonitors(true);
      if (selectedId) void loadRuns(selectedId);
    }, 10_000);
    return () => clearInterval(timer);
  }, [selectedId, loadMonitors, loadRuns]);

  const selectedMonitor = useMemo(
    () => (selectedId ? monitors.find((m) => m.id === selectedId) ?? null : null),
    [monitors, selectedId],
  );
  const selectedRequest = useMemo(
    () => requests.find((r) => r.id === savedRequestId) ?? null,
    [requests, savedRequestId],
  );
  const isMockSelected = selectedRequest ? isMockUrl(selectedRequest.url) : false;
  const intervalInvalid = !Number.isInteger(intervalSec) || intervalSec < minIntervalSec || intervalSec > maxIntervalSec;
  const isDirty = selectedMonitor
    ? name.trim() !== selectedMonitor.name ||
      savedRequestId !== selectedMonitor.savedRequestId ||
      (environmentId || null) !== selectedMonitor.environmentId ||
      intervalSec !== selectedMonitor.intervalSec
    : true;
  const atLimit = !selectedMonitor && monitors.length >= limit;
  const canSave = !saving && !atLimit && !isMockSelected && !intervalInvalid && Boolean(name.trim()) && Boolean(savedRequestId) && isDirty;

  function startNewMonitor() {
    setSelectedId(null);
    setName('');
    setSavedRequestId(requests[0]?.id ?? '');
    setEnvironmentId('');
    setIntervalSec(minIntervalSec);
    setError('');
    setStatusMsg('');
  }

  function selectMonitor(m: MonitorItem) {
    setSelectedId(m.id);
    setName(m.name);
    setSavedRequestId(m.savedRequestId);
    setEnvironmentId(m.environmentId ?? '');
    setIntervalSec(m.intervalSec);
    setError('');
    setStatusMsg('');
  }

  async function saveMonitor() {
    if (!canSave) return;
    setSaving(true);
    setError('');
    setStatusMsg('');
    try {
      const payload = {
        name: name.trim(),
        savedRequestId,
        environmentId: environmentId || null,
        intervalSec,
      };
      const res = selectedMonitor
        ? await fetch(`/api/monitors/${encodeURIComponent(selectedMonitor.id)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...UI_HEADERS },
            body: JSON.stringify(payload),
          })
        : await fetch('/api/monitors', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...UI_HEADERS },
            body: JSON.stringify({ ...payload, isActive: true }),
          });
      const data = (await res.json().catch(() => ({}))) as MonitorItem & { error?: string };
      if (!res.ok) throw new Error(data.error ?? 'Could not save monitor.');
      setSelectedId(data.id);
      setName(data.name);
      setSavedRequestId(data.savedRequestId);
      setEnvironmentId(data.environmentId ?? '');
      setIntervalSec(data.intervalSec);
      setStatusMsg(selectedMonitor ? 'Monitor updated.' : 'Monitor created.');
      await loadMonitors(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save monitor.');
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(monitor: MonitorItem) {
    setError('');
    try {
      const res = await fetch(`/api/monitors/${encodeURIComponent(monitor.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...UI_HEADERS },
        body: JSON.stringify({ isActive: !monitor.isActive }),
      });
      if (!res.ok) throw new Error('Could not update monitor.');
      await loadMonitors(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update monitor.');
    }
  }

  async function runNow(monitorId: string) {
    setRunningId(monitorId);
    setError('');
    setStatusMsg('');
    try {
      const res = await fetch(`/api/monitors/${encodeURIComponent(monitorId)}/run-now`, {
        method: 'POST',
        headers: UI_HEADERS,
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? 'Could not run monitor.');
      const target = monitors.find((m) => m.id === monitorId);
      if (target) selectMonitor(target);
      else setSelectedId(monitorId);
      setStatusMsg('Health check completed.');
      await loadMonitors(true);
      await loadRuns(monitorId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not run monitor.');
    } finally {
      setRunningId(null);
    }
  }

  async function confirmDelete() {
    if (!pendingDelete || deleteBusy) return;
    setDeleteBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/monitors/${encodeURIComponent(pendingDelete.id)}`, {
        method: 'DELETE',
        headers: UI_HEADERS,
      });
      if (!res.ok) throw new Error('Could not delete monitor.');
      if (selectedId === pendingDelete.id) startNewMonitor();
      setPendingDelete(null);
      await loadMonitors(true);
    } catch (cause) {
      setPendingDelete(null);
      setError(cause instanceof Error ? cause.message : 'Could not delete monitor.');
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <main className="workspace flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pt-3 sm:px-4 sm:pt-4">
      <div className="grid min-h-[380px] flex-1 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,40fr)_minmax(0,60fr)]">
        <section aria-label="Monitor list" className="panel flex min-h-0 flex-col overflow-hidden">
          <div className="panel-heading flex h-10 shrink-0 items-center justify-between gap-2 px-3">
            <h2 className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-300">
              <HeartPulse size={14} className="text-emerald-300" aria-hidden="true" /> Monitors ({monitors.length}/{limit})
            </h2>
            <button type="button" className="text-button text-xs" onClick={() => void loadMonitors(false)} disabled={loading}>
              <RefreshCw size={12} className={`mr-1 inline ${loading ? 'animate-spin' : ''}`} aria-hidden="true" /> Refresh
            </button>
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-xs">
            <p className="rounded border border-white/10 bg-[var(--surface-inset)] px-2.5 py-2 text-[11px] text-slate-400">
              Session-gated: active monitors run automatically only while you are signed in. List refreshes every 10s.
            </p>
            {monitors.length === 0 ? (
              <p className="py-6 text-center text-slate-400">No monitors yet. Create one on the right.</p>
            ) : (
              <ul className="space-y-2">
                {monitors.map((m) => {
                  const statusTone = !m.isActive
                    ? 'bg-slate-500/15 text-slate-300 ring-slate-400/25'
                    : m.lastOutcome === 'passed'
                      ? 'bg-emerald-500/15 text-emerald-200 ring-emerald-400/30'
                      : m.lastOutcome
                        ? 'bg-rose-500/15 text-rose-200 ring-rose-400/30'
                        : 'bg-sky-500/15 text-sky-200 ring-sky-400/30';
                  const statusLabel = !m.isActive
                    ? 'Paused'
                    : m.lastOutcome === 'passed'
                      ? 'Healthy'
                      : m.lastOutcome
                        ? `Failing (${m.consecutiveFailures})`
                        : 'Pending';
                  return (
                    <li
                      key={m.id}
                      className={`rounded-lg border p-2.5 ${selectedId === m.id ? 'border-sky-400/50 bg-sky-500/10' : 'border-white/10 bg-[var(--surface-inset)]'}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button type="button" onClick={() => selectMonitor(m)} className="min-w-0 flex-1 text-left">
                          <p className="truncate font-semibold text-slate-100">{m.name}</p>
                          <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
                            <span className={`rounded px-1 py-0.5 text-[9px] font-bold ring-1 ${methodStyles[m.requestMethod]}`}>{m.requestMethod}</span>
                            <span className="truncate">{m.requestName} · {m.intervalSec}s</span>
                          </p>
                        </button>
                        <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ring-1 ${statusTone}`}>{statusLabel}</span>
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
                          <input type="checkbox" checked={m.isActive} onChange={() => void toggleActive(m)} aria-label={`Active monitor ${m.name}`} className="accent-emerald-400" />
                          Active
                        </label>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={runningId === m.id}
                            onClick={() => void runNow(m.id)}
                            aria-label={`Run monitor ${m.name} now`}
                            className="secondary-button !min-h-[26px] !px-2 text-[11px]"
                          >
                            <Play size={11} aria-hidden="true" /> {runningId === m.id ? 'Running…' : 'Run now'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDelete(m)}
                            aria-label={`Delete monitor ${m.name}`}
                            className="rounded p-1 text-slate-400 hover:bg-rose-400/10 hover:text-rose-200"
                          >
                            <Trash2 size={13} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        <section aria-label="Monitor details" className="panel flex min-h-0 flex-col overflow-hidden">
          <div className="panel-heading flex h-10 shrink-0 items-center justify-between gap-2 px-3">
            <h2 className="truncate text-xs font-semibold uppercase tracking-wide text-slate-300">
              {selectedMonitor ? `History — ${selectedMonitor.name}` : 'Create Monitor'}
            </h2>
            {selectedMonitor && (
              <button
                type="button"
                disabled={monitors.length >= limit}
                onClick={startNewMonitor}
                className="secondary-button !min-h-[26px] !px-2 text-[11px]"
              >
                <Plus size={12} aria-hidden="true" /> Create Monitor
              </button>
            )}
          </div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3 text-xs">
            {error && <p role="alert" className="rounded border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-rose-100">{error}</p>}
            {statusMsg && <p role="status" className="rounded border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-emerald-100">{statusMsg}</p>}
            {isMockSelected && (
              <p role="alert" className="rounded border border-rose-400/35 bg-rose-500/10 px-3 py-2 text-rose-100">
                Monitors cannot target local API Mock endpoints (<code>/api/mock/*</code>). Choose a different request.
              </p>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void saveMonitor();
              }}
              className="grid gap-2.5 rounded-lg border border-white/10 bg-[var(--surface-inset)] p-3 sm:grid-cols-2"
            >
              <label className="space-y-1">
                <span className="text-slate-300">Monitor name</span>
                <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="API Health" className="form-input !h-9 text-xs" />
              </label>
              <label className="space-y-1">
                <span className="text-slate-300">Saved request</span>
                <select value={savedRequestId} onChange={(e) => setSavedRequestId(e.target.value)} className="form-input !h-9 text-xs">
                  {requests.length === 0 && <option value="">No saved requests</option>}
                  {requests.map((r) => (
                    <option key={r.id} value={r.id} className="bg-slate-900">
                      {r.method} {r.name}{isMockUrl(r.url) ? ' (mock blocked)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-slate-300">Environment</span>
                <select value={environmentId} onChange={(e) => setEnvironmentId(e.target.value)} className="form-input !h-9 text-xs">
                  <option value="" className="bg-slate-900">No env</option>
                  {environments.map((env) => (
                    <option key={env.id} value={env.id} className="bg-slate-900">{env.name}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-slate-300">Interval (seconds, {minIntervalSec}–{maxIntervalSec})</span>
                <input type="number" min={minIntervalSec} max={maxIntervalSec} value={Number.isFinite(intervalSec) ? intervalSec : ''} onChange={(e) => setIntervalSec(e.target.value === '' ? Number.NaN : Math.trunc(Number(e.target.value)))} className="form-input !h-9 text-xs" />
              </label>
              <div className="flex justify-end sm:col-span-2">
                <button type="submit" disabled={!canSave} className="send-button inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-white disabled:!cursor-not-allowed disabled:opacity-45">
                  <Save size={14} aria-hidden="true" />
                  {selectedMonitor ? 'Update Monitor' : 'Save Monitor'}
                </button>
              </div>
            </form>

            {selectedMonitor && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-300">Recent Checks ({runs.length})</h3>
                <LatencySparkline runs={runs} />
                {runs.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[420px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-white/10 text-slate-400">
                          <th className="px-2 py-1.5 font-medium">Checked</th>
                          <th className="px-2 py-1.5 font-medium">Outcome</th>
                          <th className="px-2 py-1.5 font-medium">Status</th>
                          <th className="px-2 py-1.5 font-medium">Time</th>
                          <th className="px-2 py-1.5 font-medium">Note</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {runs.slice(0, 20).map((run) => (
                          <tr key={run.id}>
                            <td className="whitespace-nowrap px-2 py-1.5 text-slate-300">{new Date(run.checkedAt).toLocaleString()}</td>
                            <td className={`px-2 py-1.5 font-medium ${run.outcome === 'passed' ? 'text-emerald-300' : 'text-rose-300'}`}>{run.outcome}</td>
                            <td className="px-2 py-1.5 text-slate-200">{run.statusCode ?? '—'}</td>
                            <td className="px-2 py-1.5 text-slate-300">{run.timeMs} ms</td>
                            <td className="max-w-[180px] truncate px-2 py-1.5 text-slate-400" title={run.error ?? ''}>{run.error ?? '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      <ConfirmModal
        open={pendingDelete !== null}
        title="Delete monitor?"
        description={pendingDelete ? `Delete monitor "${pendingDelete.name}" and its check history?` : ''}
        confirmLabel="Delete monitor"
        tone="danger"
        busy={deleteBusy}
        onCancel={() => { if (!deleteBusy) setPendingDelete(null); }}
        onConfirm={() => void confirmDelete()}
      />
    </main>
  );
}
