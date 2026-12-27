import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Download, Globe, Play, RotateCcw, Square } from 'lucide-react';
import type { SavedCollection } from '../types';
import {
  RequestQueueSelector,
  swapQueueItems,
  type QueueEntry,
  type RunnerEnvironment,
  type RunnerRequestItem,
} from './runner/RequestQueueSelector';
import { TimelineChart, type LoadTestBucket } from './loadtest/TimelineChart';

const UI_HEADERS = { 'X-Apiman-Client': 'local-ui' } as const;
const MAX_THINK_DELAY_MS = 5000;

interface LoadTestTarget {
  requestId: string;
  name: string;
  method: string;
  url: string;
}

interface LoadTestSummary {
  runId: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  cancelled: boolean;
  virtualUsers: number;
  durationSec: number;
  delayMs: number;
  targets?: LoadTestTarget[];
  totalRequests: number;
  succeeded: number;
  failed: number;
  errorCount: number;
  rps: number;
  latency: {
    min: number;
    avg: number;
    p50: number;
    p95: number;
    p99: number;
    max: number;
  };
  buckets: LoadTestBucket[];
}

function isMockUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    const pathname = parsed.pathname.toLowerCase();
    return pathname === '/api/mock' || pathname.startsWith('/api/mock/');
  } catch {
    return /\/api\/mock(?:\/|$|\?|#)/i.test(trimmed);
  }
}

export function LoadTestView({ active }: { active: boolean }) {
  const abortRef = useRef<AbortController | null>(null);

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [defaultVus, setDefaultVus] = useState(2);
  const [maxVus, setMaxVus] = useState(10);
  const [defaultDurationSec, setDefaultDurationSec] = useState(10);
  const [maxDurationSec, setMaxDurationSec] = useState(60);
  const [maxRequests, setMaxRequests] = useState(5);
  const [minDelayMs, setMinDelayMs] = useState(50);

  const [collections, setCollections] = useState<SavedCollection[]>([]);
  const [requests, setRequests] = useState<RunnerRequestItem[]>([]);
  const [environments, setEnvironments] = useState<RunnerEnvironment[]>([]);

  const [selectedEnvId, setSelectedEnvId] = useState('');
  const [virtualUsers, setVirtualUsers] = useState(2);
  const [durationSec, setDurationSec] = useState(10);
  const [delayMs, setDelayMs] = useState(100);
  const [queue, setQueue] = useState<QueueEntry[]>([]);

  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState('');
  const [buckets, setBuckets] = useState<LoadTestBucket[]>([]);
  const [summary, setSummary] = useState<LoadTestSummary | null>(null);
  const [chartMode, setChartMode] = useState<'combined' | 'throughput' | 'latency'>('combined');

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await fetch('/api/loadtest/catalog', { cache: 'no-store', headers: UI_HEADERS });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? 'Could not load Load Test catalog.');
      }
      const data = (await res.json()) as {
        defaultVus: number;
        maxVus: number;
        defaultDurationSec: number;
        maxDurationSec: number;
        maxRequests: number;
        minDelayMs: number;
        collections: SavedCollection[];
        requests: RunnerRequestItem[];
        environments: RunnerEnvironment[];
      };
      setDefaultVus(data.defaultVus);
      setMaxVus(data.maxVus);
      setDefaultDurationSec(data.defaultDurationSec);
      setMaxDurationSec(data.maxDurationSec);
      setMaxRequests(data.maxRequests);
      setMinDelayMs(data.minDelayMs);
      setVirtualUsers((current) => (current >= 1 && current <= data.maxVus ? current : data.defaultVus));
      setDurationSec((current) => (current >= 1 && current <= data.maxDurationSec ? current : data.defaultDurationSec));
      setDelayMs((current) => Math.max(data.minDelayMs, Math.min(MAX_THINK_DELAY_MS, current)));
      setCollections(data.collections);
      setRequests(data.requests);
      setEnvironments(data.environments);
      setSelectedEnvId((current) => {
        if (current && data.environments.some((env) => env.id === current)) return current;
        return data.environments.find((env) => env.isActive === 1)?.id ?? '';
      });
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : 'Could not load Load Test catalog.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (active) void loadCatalog();
  }, [active, loadCatalog]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const requestById = useMemo(() => new Map(requests.map((r) => [r.id, r])), [requests]);
  const selectedEnv = useMemo(
    () => environments.find((env) => env.id === selectedEnvId) ?? null,
    [environments, selectedEnvId],
  );
  const availableEnvKeys = useMemo(
    () => new Set(selectedEnv?.variableKeys ?? []),
    [selectedEnv],
  );

  const missingByRequestId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const req of requests) {
      const missing = req.requiredVariables.filter((name) => !availableEnvKeys.has(name));
      if (missing.length > 0) map.set(req.id, missing);
    }
    return map;
  }, [requests, availableEnvKeys]);

  const blockedMockRequestIds = useMemo(() => {
    const set = new Set<string>();
    for (const req of requests) {
      if (isMockUrl(req.url)) set.add(req.id);
    }
    return set;
  }, [requests]);

  const queuedMissingIssues = useMemo(() => {
    const issues: Array<{ queueId: string; name: string; variables: string[] }> = [];
    for (const entry of queue) {
      const req = requestById.get(entry.requestId);
      const missing = missingByRequestId.get(entry.requestId);
      if (req && missing && missing.length > 0) {
        issues.push({ queueId: entry.queueId, name: req.name, variables: missing });
      }
    }
    return issues;
  }, [queue, requestById, missingByRequestId]);

  const queuedMockIssues = useMemo(() => {
    const issues: Array<{ queueId: string; name: string }> = [];
    for (const entry of queue) {
      const req = requestById.get(entry.requestId);
      if (req && blockedMockRequestIds.has(entry.requestId)) {
        issues.push({ queueId: entry.queueId, name: req.name });
      }
    }
    return issues;
  }, [queue, requestById, blockedMockRequestIds]);

  const limitExceeded = queue.length > maxRequests;
  const vusInvalid = !Number.isInteger(virtualUsers) || virtualUsers < 1 || virtualUsers > maxVus;
  const durationInvalid = !Number.isInteger(durationSec) || durationSec < 1 || durationSec > maxDurationSec;
  const delayInvalid = !Number.isInteger(delayMs) || delayMs < minDelayMs || delayMs > MAX_THINK_DELAY_MS;
  const hasSavedRequests = requests.length > 0;
  const canStart =
    hasSavedRequests &&
    queue.length > 0 &&
    !limitExceeded &&
    !vusInvalid &&
    !durationInvalid &&
    !delayInvalid &&
    queuedMissingIssues.length === 0 &&
    queuedMockIssues.length === 0 &&
    !running;

  const liveTotals = useMemo(() => {
    if (summary) {
      return {
        totalRequests: summary.totalRequests,
        succeeded: summary.succeeded,
        failed: summary.failed,
        errorCount: summary.errorCount,
        rps: summary.rps,
        avgMs: summary.latency.avg,
        p95Ms: summary.latency.p95,
        maxMs: summary.latency.max,
      };
    }
    const totalRequests = buckets.reduce((acc, b) => acc + b.requests, 0);
    const succeeded = buckets.reduce((acc, b) => acc + b.succeeded, 0);
    const failed = buckets.reduce((acc, b) => acc + b.failed, 0);
    const errorCount = buckets.reduce((acc, b) => acc + b.errors, 0);
    const rps = buckets.length > 0 ? Math.round((totalRequests / buckets.length) * 100) / 100 : 0;
    const weightedAvg =
      totalRequests > 0
        ? Math.round((buckets.reduce((acc, b) => acc + b.avgMs * b.requests, 0) / totalRequests) * 100) / 100
        : 0;
    const p95Ms = buckets.length > 0 ? Math.max(...buckets.map((b) => b.p95Ms)) : 0;
    return { totalRequests, succeeded, failed, errorCount, rps, avgMs: weightedAvg, p95Ms, maxMs: p95Ms };
  }, [summary, buckets]);

  const successRate =
    liveTotals.totalRequests > 0 ? Math.round((liveTotals.succeeded / liveTotals.totalRequests) * 1000) / 10 : 0;

  function toggleRequest(requestId: string) {
    setRunError('');
    setQueue((current) => {
      if (current.some((item) => item.requestId === requestId)) {
        return current.filter((item) => item.requestId !== requestId);
      }
      return [...current, { queueId: crypto.randomUUID(), requestId }];
    });
  }

  function toggleCollection(collectionId: string | null) {
    setRunError('');
    const colRequestIds = requests.filter((r) => r.collectionId === collectionId).map((r) => r.id);
    if (colRequestIds.length === 0) return;
    const queuedIds = new Set(queue.map((item) => item.requestId));
    const allSelected = colRequestIds.every((id) => queuedIds.has(id));
    setQueue((current) => {
      if (allSelected) {
        const removeSet = new Set(colRequestIds);
        return current.filter((item) => !removeSet.has(item.requestId));
      }
      const existing = new Set(current.map((item) => item.requestId));
      const additions = colRequestIds
        .filter((id) => !existing.has(id))
        .map((requestId) => ({ queueId: crypto.randomUUID(), requestId }));
      return [...current, ...additions];
    });
  }

  function duplicateQueueEntry(index: number) {
    const target = queue[index];
    if (!target) return;
    setQueue((current) => {
      const next = [...current];
      next.splice(index + 1, 0, { queueId: crypto.randomUUID(), requestId: target.requestId });
      return next;
    });
  }

  function removeQueueEntry(queueId: string) {
    setQueue((current) => current.filter((item) => item.queueId !== queueId));
  }

  function moveQueueEntry(index: number, delta: -1 | 1) {
    setQueue((current) => swapQueueItems(current, index, index + delta));
  }

  function resetView() {
    abortRef.current?.abort();
    setQueue([]);
    setBuckets([]);
    setSummary(null);
    setRunError('');
    setVirtualUsers(defaultVus);
    setDurationSec(defaultDurationSec);
    setDelayMs(Math.max(minDelayMs, 100));
    setSelectedEnvId(environments.find((env) => env.isActive === 1)?.id ?? '');
  }

  async function startLoadTest() {
    if (!canStart) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setRunError('');
    setBuckets([]);
    setSummary(null);

    try {
      const res = await fetch('/api/loadtest/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...UI_HEADERS },
        signal: controller.signal,
        body: JSON.stringify({
          requestIds: queue.map((entry) => entry.requestId),
          environmentId: selectedEnvId || null,
          virtualUsers,
          durationSec,
          delayMs,
        }),
      });

      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `Load Test failed (HTTP ${res.status}).`);
      }

      if (!res.body) {
        throw new Error('Server did not return a telemetry stream.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          const event = JSON.parse(trimmed) as { type?: string } & Partial<LoadTestBucket> & Partial<LoadTestSummary>;
          if (event.type === 'tick' && typeof event.second === 'number') {
            const tick: LoadTestBucket = {
              second: event.second,
              requests: event.requests ?? 0,
              succeeded: event.succeeded ?? 0,
              failed: event.failed ?? 0,
              errors: event.errors ?? 0,
              avgMs: event.avgMs ?? 0,
              p95Ms: event.p95Ms ?? 0,
              rps: event.rps ?? 0,
            };
            setBuckets((prev) => [...prev, tick]);
          } else if (event.type === 'summary') {
            const nextSummary = event as LoadTestSummary;
            setSummary(nextSummary);
            if (Array.isArray(nextSummary.buckets)) {
              setBuckets(nextSummary.buckets);
            }
          }
        }
      }
    } catch (cause) {
      if (cause instanceof Error && cause.name === 'AbortError') {
        setRunError('Load test stopped.');
      } else {
        setRunError(cause instanceof Error ? cause.message : 'Load Test failed.');
      }
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  }

  function exportJson() {
    if (!summary) return;
    const dateStamp = summary.startedAt.slice(0, 10);
    const blob = new Blob([JSON.stringify(summary, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `apiman-loadtest-${dateStamp}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="workspace flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pt-3 sm:px-4 sm:pt-4">
      <section aria-label="Load Test controls" className="panel flex shrink-0 flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <label className="sr-only" htmlFor="loadtest-env-select">Load Test environment</label>
            <Globe size={14} className="text-slate-400" aria-hidden="true" />
            <select
              id="loadtest-env-select"
              value={selectedEnvId}
              onChange={(event) => { setSelectedEnvId(event.target.value); setRunError(''); }}
              className="form-input !h-9 w-auto max-w-[150px] !py-0 text-xs"
            >
              <option value="" className="bg-slate-900 text-slate-200">No env</option>
              {environments.map((env) => (
                <option key={env.id} value={env.id} className="bg-slate-900 text-slate-200">{env.name}</option>
              ))}
            </select>
          </div>
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-300" title={`Concurrent virtual users (1–${maxVus})`}>
            <span>VUs</span>
            <input
              type="number"
              aria-label="Virtual users"
              min={1}
              max={maxVus}
              step={1}
              value={Number.isFinite(virtualUsers) ? virtualUsers : ''}
              onChange={(event) => {
                const raw = event.target.value;
                setVirtualUsers(raw === '' ? Number.NaN : Math.trunc(Number(raw)));
                setRunError('');
              }}
              className="form-input !h-9 w-[58px] !px-2 !py-0 text-xs"
            />
            <span className="text-[11px] text-slate-400">/ {maxVus}</span>
          </label>
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-300" title={`Run duration in seconds (1–${maxDurationSec})`}>
            <span>Duration (s)</span>
            <input
              type="number"
              aria-label="Duration (seconds)"
              min={1}
              max={maxDurationSec}
              step={1}
              value={Number.isFinite(durationSec) ? durationSec : ''}
              onChange={(event) => {
                const raw = event.target.value;
                setDurationSec(raw === '' ? Number.NaN : Math.trunc(Number(raw)));
                setRunError('');
              }}
              className="form-input !h-9 w-[62px] !px-2 !py-0 text-xs"
            />
          </label>
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-300" title={`Think delay between requests per VU (${minDelayMs}–${MAX_THINK_DELAY_MS} ms)`}>
            <span>Delay (ms)</span>
            <input
              type="number"
              aria-label="Think delay (ms)"
              min={minDelayMs}
              max={MAX_THINK_DELAY_MS}
              step={50}
              value={Number.isFinite(delayMs) ? delayMs : ''}
              onChange={(event) => {
                const raw = event.target.value;
                setDelayMs(raw === '' ? Number.NaN : Math.trunc(Number(raw)));
                setRunError('');
              }}
              className="form-input !h-9 w-[74px] !px-2 !py-0 text-xs"
            />
          </label>
          <span
            className={`rounded-md px-2 py-0.5 text-xs font-medium ring-1 ${
              limitExceeded
                ? 'bg-rose-500/15 text-rose-200 ring-rose-400/35'
                : 'bg-slate-500/15 text-slate-300 ring-slate-400/25'
            }`}
          >
            Selected: {queue.length} / {maxRequests} max
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="secondary-button !min-h-[34px] text-xs"
            onClick={resetView}
            disabled={queue.length === 0 && !summary && buckets.length === 0 && !runError}
          >
            <RotateCcw size={13} aria-hidden="true" /> Reset
          </button>
          <button
            type="button"
            className="secondary-button !min-h-[34px] text-xs"
            disabled={!summary}
            onClick={exportJson}
          >
            <Download size={13} aria-hidden="true" /> Export JSON
          </button>
          {running ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-rose-400/40 bg-rose-500/20 px-3.5 text-xs font-semibold text-rose-100 hover:bg-rose-500/30"
            >
              <Square size={12} aria-hidden="true" /> Stop
            </button>
          ) : (
            <button
              type="button"
              disabled={!canStart}
              onClick={() => void startLoadTest()}
              className="send-button inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-white disabled:!cursor-not-allowed disabled:opacity-45"
            >
              <Play size={13} aria-hidden="true" /> Start
            </button>
          )}
        </div>
      </section>

      {loadError && (
        <p role="alert" className="shrink-0 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
          {loadError}
        </p>
      )}
      {limitExceeded && (
        <p role="alert" className="shrink-0 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
          Limit exceeded: you selected {queue.length} requests, but the maximum allowed for Load Test is {maxRequests}.
        </p>
      )}
      {vusInvalid && (
        <p role="alert" className="shrink-0 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
          Virtual users must be a whole number between 1 and {maxVus}.
        </p>
      )}
      {durationInvalid && (
        <p role="alert" className="shrink-0 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
          Duration must be a whole number between 1 and {maxDurationSec} seconds.
        </p>
      )}
      {delayInvalid && (
        <p role="alert" className="shrink-0 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
          Think delay must be a whole number between {minDelayMs} and {MAX_THINK_DELAY_MS} ms.
        </p>
      )}
      {queuedMockIssues.length > 0 && (
        <div role="alert" className="shrink-0 rounded-lg border border-rose-400/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
          <p className="font-medium">Load Test blocked — API Mock endpoints are not allowed in Load Test:</p>
          <ul className="mt-1 list-disc pl-5">
            {queuedMockIssues.map((issue) => (
              <li key={issue.queueId}>
                <strong>{issue.name}</strong> targets <code>/api/mock/*</code>. Remove it to start.
              </li>
            ))}
          </ul>
        </div>
      )}
      {queuedMissingIssues.length > 0 && (
        <div role="alert" className="shrink-0 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
          <p className="font-medium">Load Test blocked — missing environment variables:</p>
          <ul className="mt-1 list-disc pl-5">
            {queuedMissingIssues.map((issue) => (
              <li key={issue.queueId}>
                <strong>{issue.name}</strong>: {issue.variables.map((v) => `{{${v}}}`).join(', ')}
              </li>
            ))}
          </ul>
        </div>
      )}
      {runError && (
        <p role="alert" className="shrink-0 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
          {runError}
        </p>
      )}

      <div className="grid min-h-[360px] flex-1 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,38fr)_minmax(0,62fr)]">
        <RequestQueueSelector
          collections={collections}
          requests={requests}
          queue={queue}
          missingByRequestId={missingByRequestId}
          blockedRequestIds={blockedMockRequestIds}
          blockedLabel="Mock blocked"
          loading={loading}
          emptyHint="Save requests in Workbench before using Load Test."
          queueTitle="Target Queue"
          panelLabel="Load Test target selector"
          queueLabel="Load Test target queue"
          onRefresh={() => void loadCatalog()}
          onToggleRequest={toggleRequest}
          onToggleCollection={toggleCollection}
          onMoveEntry={moveQueueEntry}
          onDuplicateEntry={duplicateQueueEntry}
          onRemoveEntry={removeQueueEntry}
        />

        <section aria-label="Load Test telemetry" className="panel flex min-h-0 flex-col overflow-hidden">
          <div className="panel-heading flex h-10 shrink-0 flex-wrap items-center justify-between gap-2 px-3">
            <h2 className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-300">
              <Activity size={14} className="text-sky-300" aria-hidden="true" /> Timeline &amp; Metrics
            </h2>
            <div className="inline-flex rounded-md border border-white/10 bg-[var(--surface-inset)] p-0.5 text-[11px]" role="group" aria-label="Chart mode">
              {(['combined', 'throughput', 'latency'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={chartMode === mode}
                  onClick={() => setChartMode(mode)}
                  className={`rounded px-2 py-0.5 capitalize ${chartMode === mode ? 'bg-slate-700/80 text-white' : 'text-slate-400 hover:text-slate-100'}`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
              <div className="rounded-lg border border-white/10 bg-[var(--surface-inset)] p-2.5">
                <p className="text-[10px] uppercase tracking-wide text-slate-400">Requests</p>
                <p className="mt-0.5 text-base font-semibold text-slate-100">{liveTotals.totalRequests}</p>
              </div>
              <div className="rounded-lg border border-white/10 bg-[var(--surface-inset)] p-2.5">
                <p className="text-[10px] uppercase tracking-wide text-slate-400">Success</p>
                <p className="mt-0.5 text-base font-semibold text-emerald-300">{successRate}%</p>
              </div>
              <div className="rounded-lg border border-white/10 bg-[var(--surface-inset)] p-2.5">
                <p className="text-[10px] uppercase tracking-wide text-slate-400">RPS</p>
                <p className="mt-0.5 text-base font-semibold text-sky-300">{liveTotals.rps}</p>
              </div>
              <div className="rounded-lg border border-white/10 bg-[var(--surface-inset)] p-2.5">
                <p className="text-[10px] uppercase tracking-wide text-slate-400">Avg ms</p>
                <p className="mt-0.5 text-base font-semibold text-slate-100">{liveTotals.avgMs}</p>
              </div>
              <div className="rounded-lg border border-white/10 bg-[var(--surface-inset)] p-2.5">
                <p className="text-[10px] uppercase tracking-wide text-slate-400">p95 ms</p>
                <p className="mt-0.5 text-base font-semibold text-amber-200">{liveTotals.p95Ms}</p>
              </div>
              <div className="rounded-lg border border-white/10 bg-[var(--surface-inset)] p-2.5">
                <p className="text-[10px] uppercase tracking-wide text-slate-400">Errors</p>
                <p className={`mt-0.5 text-base font-semibold ${liveTotals.failed + liveTotals.errorCount > 0 ? 'text-rose-300' : 'text-slate-200'}`}>
                  {liveTotals.failed + liveTotals.errorCount}
                </p>
              </div>
            </div>

            <TimelineChart
              buckets={buckets}
              durationSec={durationSec}
              running={running}
              mode={chartMode}
            />

            {summary && (
              <div className="rounded-lg border border-white/10 bg-[var(--surface-inset)] p-3 text-xs text-slate-300">
                <p className="font-semibold text-slate-100">
                  Run Summary {summary.cancelled ? '(stopped early)' : '(completed)'}
                </p>
                <p className="mt-1 text-slate-400">
                  {summary.virtualUsers} VU(s) · {(summary.durationMs / 1000).toFixed(2)}s elapsed · {summary.delayMs} ms delay
                  {' · '}Latency: min {summary.latency.min} ms · p50 {summary.latency.p50} ms · p95 {summary.latency.p95} ms · p99 {summary.latency.p99} ms · max {summary.latency.max} ms
                </p>
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
