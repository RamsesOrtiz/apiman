import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Globe,
  Play,
  RotateCcw,
  X,
} from 'lucide-react';
import type { SavedCollection } from '../types';
import {
  RequestQueueSelector,
  swapQueueItems,
  type QueueEntry,
  type RunnerEnvironment,
  type RunnerRequestItem,
} from './runner/RequestQueueSelector';
import { RunnerExportModal } from './runner/RunnerExportModal';
import { RunnerResultsPane, type RunnerResultPayload } from './runner/RunnerResultsPane';

const UI_HEADERS = { 'X-Apiman-Client': 'local-ui' } as const;

export function RunnerView({ active }: { active: boolean }) {
  const abortRef = useRef<AbortController | null>(null);

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [maxRequests, setMaxRequests] = useState(10);
  const [maxIterations, setMaxIterations] = useState(10);
  const [maxDelayMs, setMaxDelayMs] = useState(10_000);
  const [maxTotalExecutions, setMaxTotalExecutions] = useState(50);
  const [collections, setCollections] = useState<SavedCollection[]>([]);
  const [requests, setRequests] = useState<RunnerRequestItem[]>([]);
  const [environments, setEnvironments] = useState<RunnerEnvironment[]>([]);

  const [selectedEnvId, setSelectedEnvId] = useState<string>('');
  const [stopOnError, setStopOnError] = useState(true);
  const [iterations, setIterations] = useState(1);
  const [delayMs, setDelayMs] = useState(0);
  const [queue, setQueue] = useState<QueueEntry[]>([]);

  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState('');
  const [runResult, setRunResult] = useState<RunnerResultPayload | null>(null);
  const [expandedRows, setExpandedRows] = useState<Set<number>>(new Set());

  const [exportOpen, setExportOpen] = useState(false);
  const [redactExport, setRedactExport] = useState(true);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await fetch('/api/runner/catalog', { cache: 'no-store', headers: UI_HEADERS });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? 'Could not load runner catalog.');
      }
      const data = (await res.json()) as {
        maxRequests: number;
        maxIterations?: number;
        maxDelayMs?: number;
        maxTotalExecutions?: number;
        collections: SavedCollection[];
        requests: RunnerRequestItem[];
        environments: RunnerEnvironment[];
      };
      setMaxRequests(data.maxRequests);
      if (typeof data.maxIterations === 'number') setMaxIterations(data.maxIterations);
      if (typeof data.maxDelayMs === 'number') setMaxDelayMs(data.maxDelayMs);
      if (typeof data.maxTotalExecutions === 'number') setMaxTotalExecutions(data.maxTotalExecutions);
      setCollections(data.collections);
      setRequests(data.requests);
      setEnvironments(data.environments);
      setSelectedEnvId((current) => {
        if (current && data.environments.some((env) => env.id === current)) return current;
        return data.environments.find((env) => env.isActive === 1)?.id ?? '';
      });
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : 'Could not load runner catalog.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (active) void loadCatalog();
  }, [active, loadCatalog]);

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

  const queuedIds = useMemo(() => new Set(queue.map((item) => item.requestId)), [queue]);
  const limitExceeded = queue.length > maxRequests;
  const iterationsInvalid = !Number.isInteger(iterations) || iterations < 1 || iterations > maxIterations;
  const delayInvalid = !Number.isInteger(delayMs) || delayMs < 0 || delayMs > maxDelayMs;
  const plannedExecutions = iterationsInvalid ? 0 : queue.length * iterations;
  const totalLimitExceeded = plannedExecutions > maxTotalExecutions;
  const hasSavedRequests = requests.length > 0;
  const canRun =
    hasSavedRequests &&
    queue.length > 0 &&
    !limitExceeded &&
    !iterationsInvalid &&
    !delayInvalid &&
    !totalLimitExceeded &&
    queuedMissingIssues.length === 0 &&
    !running;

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

  function resetRunner() {
    abortRef.current?.abort();
    setQueue([]);
    setRunResult(null);
    setRunError('');
    setExpandedRows(new Set());
    setStopOnError(true);
    setIterations(1);
    setDelayMs(0);
    setSelectedEnvId(environments.find((env) => env.isActive === 1)?.id ?? '');
  }

  async function runQueue() {
    if (!canRun) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setRunError('');
    setExpandedRows(new Set());
    try {
      const res = await fetch('/api/runner/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...UI_HEADERS },
        signal: controller.signal,
        body: JSON.stringify({
          requestIds: queue.map((entry) => entry.requestId),
          environmentId: selectedEnvId || null,
          stopOnError,
          iterations,
          delayMs,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as RunnerResultPayload & { error?: string };
      if (!res.ok) {
        throw new Error(payload.error ?? `Runner failed (HTTP ${res.status}).`);
      }
      setRunResult(payload);
    } catch (cause) {
      if (cause instanceof Error && cause.name === 'AbortError') {
        setRunError('Run cancelled.');
      } else {
        setRunError(cause instanceof Error ? cause.message : 'Runner failed.');
      }
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  }

  function toggleRow(index: number) {
    setExpandedRows((current) => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  }

  function exportJson() {
    if (!runResult) return;
    const exportPayload = {
      ...runResult,
      redacted: redactExport,
      results: runResult.results.map((item) => ({
        index: item.index,
        ...(item.iteration !== undefined ? { iteration: item.iteration } : {}),
        requestId: item.requestId,
        name: item.name,
        method: item.method,
        url: item.url,
        outcome: item.outcome,
        ...(item.error ? { error: item.error } : {}),
        ...(item.request
          ? {
              request: {
                headers: redactExport ? (item.request.headersRedacted ?? item.request.headers) : item.request.headers,
                auth: item.request.auth,
                body: item.request.body,
                allowPrivateNetwork: item.request.allowPrivateNetwork,
              },
            }
          : {}),
        ...(item.response
          ? {
              response: {
                status: item.response.status,
                statusText: item.response.statusText,
                timeMs: item.response.timeMs,
                sizeBytes: item.response.sizeBytes,
                headers: redactExport ? (item.response.headersRedacted ?? item.response.headers) : item.response.headers,
                body: item.response.body,
              },
            }
          : {}),
      })),
    };
    const dateStamp = runResult.startedAt.slice(0, 10);
    const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `apiman-runner-${dateStamp}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setExportOpen(false);
  }

  return (
    <main className="workspace flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pt-3 sm:px-4 sm:pt-4">
      <section aria-label="Runner controls" className="panel flex shrink-0 flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <label className="sr-only" htmlFor="runner-env-select">Runner environment</label>
            <Globe size={14} className="text-slate-400" aria-hidden="true" />
            <select
              id="runner-env-select"
              value={selectedEnvId}
              onChange={(event) => { setSelectedEnvId(event.target.value); setRunError(''); }}
              className="form-input !h-9 w-auto max-w-[160px] !py-0 text-xs"
            >
              <option value="" className="bg-slate-900 text-slate-200">No env</option>
              {environments.map((env) => (
                <option key={env.id} value={env.id} className="bg-slate-900 text-slate-200">{env.name}</option>
              ))}
            </select>
          </div>
          <label
            className="inline-flex items-center gap-1.5 text-xs text-slate-300"
            title={`Maximum ${maxIterations} iterations per run (configured via APIMAN_RUNNER_MAX_ITERATIONS)`}
          >
            <span>Iterations</span>
            <input
              type="number"
              aria-label="Runner iterations"
              min={1}
              max={maxIterations}
              step={1}
              value={Number.isFinite(iterations) ? iterations : ''}
              onChange={(event) => {
                const raw = event.target.value;
                setIterations(raw === '' ? Number.NaN : Math.trunc(Number(raw)));
                setRunError('');
              }}
              className="form-input !h-9 w-[64px] !px-2 !py-0 text-xs"
            />
            <span className="text-[11px] text-slate-400">/ {maxIterations}</span>
          </label>
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-300" title="Delay after each response before sending the next request (e.g. 100 or 1000 ms)">
            <span>Delay (ms)</span>
            <input
              type="number"
              aria-label="Runner base delay (ms)"
              min={0}
              max={maxDelayMs}
              step={50}
              value={Number.isFinite(delayMs) ? delayMs : ''}
              onChange={(event) => {
                const raw = event.target.value;
                setDelayMs(raw === '' ? Number.NaN : Math.trunc(Number(raw)));
                setRunError('');
              }}
              className="form-input !h-9 w-[82px] !px-2 !py-0 text-xs"
            />
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={stopOnError}
              onChange={(event) => setStopOnError(event.target.checked)}
              className="accent-sky-400"
            />
            Stop on first error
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
          {iterations > 1 && !iterationsInvalid && (
            <span
              className={`rounded-md px-2 py-0.5 text-xs font-medium ring-1 ${
                totalLimitExceeded
                  ? 'bg-rose-500/15 text-rose-200 ring-rose-400/35'
                  : 'bg-sky-500/15 text-sky-200 ring-sky-400/30'
              }`}
            >
              Total runs: {plannedExecutions} / {maxTotalExecutions} max
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="secondary-button !min-h-[34px] text-xs"
            onClick={resetRunner}
            disabled={queue.length === 0 && !runResult && !runError && stopOnError && iterations === 1 && delayMs === 0}
          >
            <RotateCcw size={13} aria-hidden="true" /> Reset
          </button>
          <button
            type="button"
            className="secondary-button !min-h-[34px] text-xs"
            disabled={!runResult}
            onClick={() => setExportOpen(true)}
          >
            <Download size={13} aria-hidden="true" /> Export JSON
          </button>
          {running ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-rose-400/40 bg-rose-500/20 px-3.5 text-xs font-semibold text-rose-100 hover:bg-rose-500/30"
            >
              <X size={14} aria-hidden="true" /> Cancel
            </button>
          ) : (
            <button
              type="button"
              disabled={!canRun}
              onClick={() => void runQueue()}
              className="send-button inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-white disabled:!cursor-not-allowed disabled:opacity-45"
            >
              <Play size={13} aria-hidden="true" /> Run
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
          Limit exceeded: you selected {queue.length} requests, but the maximum allowed per run is {maxRequests}. Remove {queue.length - maxRequests} request(s) to continue.
        </p>
      )}
      {iterationsInvalid && (
        <p role="alert" className="shrink-0 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
          Iterations must be a whole number between 1 and {maxIterations}.
        </p>
      )}
      {delayInvalid && (
        <p role="alert" className="shrink-0 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
          Base delay must be a whole number between 0 and {maxDelayMs} ms.
        </p>
      )}
      {totalLimitExceeded && (
        <p role="alert" className="shrink-0 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
          Total execution limit exceeded: {queue.length} × {iterations} = {plannedExecutions}, but the maximum allowed is {maxTotalExecutions}.
        </p>
      )}
      {queuedMissingIssues.length > 0 && (
        <div role="alert" className="shrink-0 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
          <p className="font-medium">Run blocked — missing environment variables:</p>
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

      <div className="grid min-h-[340px] flex-1 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,42fr)_minmax(0,58fr)]">
        <RequestQueueSelector
          collections={collections}
          requests={requests}
          queue={queue}
          missingByRequestId={missingByRequestId}
          loading={loading}
          onRefresh={() => void loadCatalog()}
          onToggleRequest={toggleRequest}
          onToggleCollection={toggleCollection}
          onMoveEntry={moveQueueEntry}
          onDuplicateEntry={duplicateQueueEntry}
          onRemoveEntry={removeQueueEntry}
        />

        <RunnerResultsPane
          running={running}
          plannedExecutions={plannedExecutions}
          queueLength={queue.length}
          iterations={iterations}
          runResult={runResult}
          expandedRows={expandedRows}
          onToggleRow={toggleRow}
        />
      </div>

      <RunnerExportModal
        open={exportOpen}
        redactExport={redactExport}
        onRedactChange={setRedactExport}
        onClose={() => setExportOpen(false)}
        onExport={exportJson}
      />
    </main>
  );
}
