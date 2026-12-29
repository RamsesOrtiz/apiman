import CodeMirror from '@uiw/react-codemirror';
import { json } from '@codemirror/lang-json';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { HttpMethod, ProxyAuthConfig } from '../../types';
import { editorSearchExtension, isJsonPayload } from '../../utils/editorSearch';
import { formatSize, methodStyles, prettyBody, statusMeta } from '../../utils/http';
import { useTheme } from '../../theme';

const JSON_RO_EXT = [json(), editorSearchExtension];
const TEXT_RO_EXT = [editorSearchExtension];

export interface AssertionResultItem {
  id: string;
  target: string;
  property: string | null;
  operator: string;
  expected: string | null;
  passed: boolean;
  actual: string | null;
  message: string;
}

export interface RunnerResultEntry {
  index: number;
  iteration?: number;
  requestId: string;
  name: string;
  method: HttpMethod;
  url: string;
  outcome: 'passed' | 'failed' | 'error' | 'skipped';
  error?: string;
  assertions?: AssertionResultItem[];
  request?: {
    headers: Record<string, string>;
    headersRedacted?: Record<string, string>;
    auth: ProxyAuthConfig;
    body: string;
    allowPrivateNetwork: boolean;
  };
  response?: {
    status: number;
    statusText: string;
    timeMs: number;
    sizeBytes: number;
    headers: Record<string, string>;
    headersRedacted?: Record<string, string>;
    body: string;
  };
}

export interface RunnerResultPayload {
  runId: string;
  startedAt: string;
  finishedAt: string;
  totalElapsedMs?: number;
  environmentId: string | null;
  environmentName: string | null;
  maxRequests: number;
  maxIterations?: number;
  maxDelayMs?: number;
  maxTotalExecutions?: number;
  iterations: number;
  delayMs: number;
  totalDelayMs: number;
  stopOnError: boolean;
  total: number;
  succeeded: number;
  failed: number;
  skipped: number;
  results: RunnerResultEntry[];
}

function formatElapsed(ms: number): string {
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  return `${Math.round(ms)} ms`;
}

export function RunnerResultsPane({
  running,
  plannedExecutions,
  queueLength,
  iterations,
  runResult,
  expandedRows,
  onToggleRow,
}: {
  running: boolean;
  plannedExecutions: number;
  queueLength: number;
  iterations: number;
  runResult: RunnerResultPayload | null;
  expandedRows: Set<number>;
  onToggleRow: (index: number) => void;
}) {
  const { theme } = useTheme();
  return (
    <section aria-label="Runner results" className="panel flex min-h-0 flex-col overflow-hidden">
      <div className="panel-heading flex h-10 shrink-0 items-center justify-between gap-2 px-3">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-300">Results</h2>
        {runResult && (
          <span role="status" className="text-xs text-slate-300">
            <span className="text-emerald-300">{runResult.succeeded} passed</span>
            {' · '}
            <span className="text-rose-300">{runResult.failed} failed</span>
            {runResult.skipped > 0 && (
              <>
                {' · '}
                <span className="text-slate-400">{runResult.skipped} skipped</span>
              </>
            )}
            {typeof runResult.totalElapsedMs === 'number' && (
              <>
                {' · '}
                <span
                  className="text-sky-200"
                  title={
                    runResult.totalDelayMs > 0
                      ? `Includes ${formatElapsed(runResult.totalDelayMs)} total delay`
                      : 'Total elapsed time'
                  }
                >
                  Total: {formatElapsed(runResult.totalElapsedMs)}
                </span>
              </>
            )}
          </span>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {running ? (
          <div className="grid h-full min-h-[160px] place-items-center text-sm text-slate-300">
            <span className="inline-flex items-center gap-2">
              <span className="spinner" aria-hidden="true" />
              Running {plannedExecutions} execution(s){iterations > 1 ? ` (${queueLength} × ${iterations})` : ''}…
            </span>
          </div>
        ) : !runResult ? (
          <div className="grid h-full min-h-[160px] place-items-center text-center text-xs text-slate-400">
            <div>
              <p className="text-sm font-medium text-slate-200">No run results yet</p>
              <p className="mt-1">Select requests in the left pane and click Run.</p>
            </div>
          </div>
        ) : (
          <ul className="space-y-2">
            {runResult.results.map((item) => {
              const expanded = expandedRows.has(item.index);
              const res = item.response;
              const meta = res ? statusMeta(res.status) : null;
              const pretty = res ? prettyBody(res.body) : '';
              const isJson = res ? isJsonPayload(res.body, res.headers['content-type']) : false;
              return (
                <li key={`${item.index}-${item.requestId}`} className="overflow-hidden rounded-lg border border-white/10 bg-[var(--surface-inset)]">
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => onToggleRow(item.index)}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-white/[0.04]"
                  >
                    {expanded ? <ChevronDown size={14} className="shrink-0 text-slate-400" aria-hidden="true" /> : <ChevronRight size={14} className="shrink-0 text-slate-400" aria-hidden="true" />}
                    <span className={`w-[48px] shrink-0 rounded px-1 py-0.5 text-center text-[10px] font-bold ring-1 ${methodStyles[item.method]}`}>
                      {item.method}
                    </span>
                    {runResult.iterations > 1 && item.iteration !== undefined && (
                      <span className="shrink-0 rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-sky-200 ring-1 ring-sky-400/25">
                        Iter {item.iteration}
                      </span>
                    )}
                    <span className="min-w-0 flex-1 truncate font-medium text-slate-100">{item.name}</span>
                    {res && meta ? (
                      <span className={`shrink-0 rounded px-1.5 py-0.5 font-semibold ring-1 ${meta.className}`}>
                        {res.status} {res.statusText}
                      </span>
                    ) : (
                      <span className="shrink-0 rounded bg-rose-500/15 px-1.5 py-0.5 font-medium text-rose-200 ring-1 ring-rose-400/30">
                        {item.outcome === 'skipped' ? 'Skipped' : 'Error'}
                      </span>
                    )}
                    {item.assertions && item.assertions.length > 0 && (() => {
                      const passedCount = item.assertions.filter((a) => a.passed).length;
                      const allPassed = passedCount === item.assertions.length;
                      return (
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 font-medium ring-1 ${
                            allPassed
                              ? 'bg-emerald-500/15 text-emerald-200 ring-emerald-400/30'
                              : 'bg-rose-500/15 text-rose-200 ring-rose-400/30'
                          }`}
                        >
                          {passedCount}/{item.assertions.length} assert
                        </span>
                      );
                    })()}
                    {res && <span className="hidden shrink-0 text-slate-400 sm:inline">{res.timeMs} ms</span>}
                    {res && <span className="hidden shrink-0 text-slate-400 md:inline">{formatSize(res.sizeBytes)}</span>}
                  </button>

                  {expanded && (
                    <div className="space-y-3 border-t border-white/10 p-3 text-xs">
                      <p className="break-all font-mono text-slate-300">{item.url}</p>
                      {item.error && (
                        <p className="rounded border border-rose-400/30 bg-rose-500/10 px-2.5 py-1.5 text-rose-100">{item.error}</p>
                      )}
                      {item.assertions && item.assertions.length > 0 && (
                        <ul className="space-y-1">
                          {item.assertions.map((a) => (
                            <li
                              key={a.id}
                              className={`rounded border px-2 py-1 font-mono text-[11px] ${
                                a.passed
                                  ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200'
                                  : 'border-rose-400/30 bg-rose-500/10 text-rose-200'
                              }`}
                            >
                              {a.message}
                            </li>
                          ))}
                        </ul>
                      )}
                      {res && (
                        <div className="space-y-2">
                          <p className="font-semibold uppercase tracking-wide text-slate-400">Response Body</p>
                          <div className="h-[180px] overflow-hidden rounded border border-white/10">
                            <CodeMirror
                              value={pretty}
                              extensions={isJson ? JSON_RO_EXT : TEXT_RO_EXT}
                              theme={theme}
                              height="100%"
                              className="cm-fill cm-readonly"
                              aria-label={`Response body for ${item.name}`}
                              editable={false}
                              basicSetup={{ lineNumbers: true, foldGutter: false, highlightActiveLine: false }}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
