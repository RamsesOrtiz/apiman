import { useMemo } from 'react';
import { ArrowDown, ArrowUp, Copy, Trash2 } from 'lucide-react';
import type { HttpMethod, SavedCollection } from '../../types';
import { methodStyles } from '../../utils/http';

export interface RunnerRequestItem {
  id: string;
  collectionId: string | null;
  name: string;
  method: HttpMethod;
  url: string;
  sortOrder: number;
  requiredVariables: string[];
}

export interface RunnerEnvironment {
  id: string;
  name: string;
  isActive: number;
  variableKeys: string[];
}

export interface QueueEntry {
  queueId: string;
  requestId: string;
}

export function swapQueueItems<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (toIndex < 0 || toIndex >= items.length) return items;
  const copy = [...items];
  const [moved] = copy.splice(fromIndex, 1);
  if (moved === undefined) return items;
  copy.splice(toIndex, 0, moved);
  return copy;
}

export function RequestQueueSelector({
  collections,
  requests,
  queue,
  missingByRequestId,
  blockedRequestIds,
  blockedLabel = 'Blocked',
  loading,
  emptyHint = 'Save requests in Workbench before using the Runner.',
  queueTitle = 'Run Queue',
  panelLabel = 'Collections and run queue',
  queueLabel = 'Run order queue',
  onRefresh,
  onToggleRequest,
  onToggleCollection,
  onMoveEntry,
  onDuplicateEntry,
  onRemoveEntry,
}: {
  collections: SavedCollection[];
  requests: RunnerRequestItem[];
  queue: QueueEntry[];
  missingByRequestId: Map<string, string[]>;
  blockedRequestIds?: Set<string>;
  blockedLabel?: string;
  loading: boolean;
  emptyHint?: string;
  queueTitle?: string;
  panelLabel?: string;
  queueLabel?: string;
  onRefresh: () => void;
  onToggleRequest: (requestId: string) => void;
  onToggleCollection: (collectionId: string | null) => void;
  onMoveEntry: (index: number, delta: -1 | 1) => void;
  onDuplicateEntry: (index: number) => void;
  onRemoveEntry: (queueId: string) => void;
}) {
  const requestById = useMemo(() => new Map(requests.map((r) => [r.id, r])), [requests]);
  const groupedCollections = useMemo(
    () => [
      ...collections.map((c) => ({ id: c.id, name: c.name })),
      { id: null, name: 'Uncategorized' },
    ],
    [collections],
  );
  const queuedIds = useMemo(() => new Set(queue.map((item) => item.requestId)), [queue]);
  const hasSavedRequests = requests.length > 0;

  return (
    <section aria-label={panelLabel} className="panel flex min-h-0 flex-col overflow-hidden">
      <div className="panel-heading flex h-10 shrink-0 items-center justify-between px-3">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-300">Collections &amp; Queue</h2>
        <button type="button" className="text-button text-xs" onClick={onRefresh} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
        {!hasSavedRequests ? (
          <div className="py-8 text-center text-sm text-slate-400">
            <p className="font-medium text-slate-200">No saved collections or requests</p>
            <p className="mt-1 text-xs">{emptyHint}</p>
          </div>
        ) : (
          <>
            <div className="space-y-3">
              {groupedCollections.map((group) => {
                const colRequests = requests.filter((r) => r.collectionId === group.id);
                if (colRequests.length === 0) return null;
                const selectedCount = colRequests.filter((r) => queuedIds.has(r.id)).length;
                const allChecked = selectedCount === colRequests.length;
                const indeterminate = selectedCount > 0 && !allChecked;
                return (
                  <section key={group.id ?? 'uncategorized'} className="rounded-lg border border-white/10 bg-[var(--surface-inset)] p-2.5">
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-200">
                      <input
                        type="checkbox"
                        checked={allChecked}
                        ref={(el) => { if (el) el.indeterminate = indeterminate; }}
                        onChange={() => onToggleCollection(group.id)}
                        aria-label={`Select collection ${group.name}`}
                        className="accent-sky-400"
                      />
                      <span className="truncate">{group.name}</span>
                      <span className="ml-auto font-normal text-slate-400">{selectedCount}/{colRequests.length}</span>
                    </label>
                    <ul className="mt-2 space-y-1 pl-5">
                      {colRequests.map((req) => {
                        const missing = missingByRequestId.get(req.id);
                        const isBlocked = blockedRequestIds?.has(req.id) ?? false;
                        return (
                          <li key={req.id}>
                            <label className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs hover:bg-white/[0.04]">
                              <input
                                type="checkbox"
                                checked={queuedIds.has(req.id)}
                                onChange={() => onToggleRequest(req.id)}
                                aria-label={`Select request ${req.name}`}
                                className="accent-sky-400"
                              />
                              <span className={`w-[48px] shrink-0 rounded px-1 py-0.5 text-center text-[10px] font-bold ring-1 ${methodStyles[req.method]}`}>
                                {req.method}
                              </span>
                              <span className="min-w-0 flex-1 truncate text-slate-100">{req.name}</span>
                              {isBlocked && (
                                <span className="shrink-0 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-200 ring-1 ring-rose-400/30">
                                  {blockedLabel}
                                </span>
                              )}
                              {missing && missing.length > 0 && (
                                <span
                                  title={`Missing variables: ${missing.map((v) => `{{${v}}}`).join(', ')}`}
                                  className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-200 ring-1 ring-amber-400/30"
                                >
                                  Missing vars
                                </span>
                              )}
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </div>

            <section aria-label={queueLabel} className="space-y-2 border-t border-white/10 pt-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-300">{queueTitle} ({queue.length})</h3>
              {queue.length === 0 ? (
                <p className="rounded-lg border border-dashed border-white/10 p-3 text-center text-xs text-slate-400">
                  Select collections or requests above to build the run queue.
                </p>
              ) : (
                <ol className="space-y-1.5">
                  {queue.map((entry, index) => {
                    const req = requestById.get(entry.requestId);
                    if (!req) return null;
                    return (
                      <li key={entry.queueId} className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[var(--surface-inset)] px-2 py-1.5 text-xs">
                        <span className="w-5 shrink-0 text-center font-mono text-slate-500">{index + 1}</span>
                        <span className={`w-[46px] shrink-0 rounded px-1 py-0.5 text-center text-[10px] font-bold ring-1 ${methodStyles[req.method]}`}>
                          {req.method}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-slate-100">{req.name}</span>
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() => onMoveEntry(index, -1)}
                          aria-label={`Move ${req.name} up in queue`}
                          className="rounded p-1 text-slate-400 hover:bg-white/[0.08] hover:text-slate-100 disabled:opacity-30"
                        >
                          <ArrowUp size={13} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={index === queue.length - 1}
                          onClick={() => onMoveEntry(index, 1)}
                          aria-label={`Move ${req.name} down in queue`}
                          className="rounded p-1 text-slate-400 hover:bg-white/[0.08] hover:text-slate-100 disabled:opacity-30"
                        >
                          <ArrowDown size={13} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicateEntry(index)}
                          aria-label={`Duplicate ${req.name} in queue`}
                          title="Duplicate in queue"
                          className="rounded p-1 text-slate-400 hover:bg-white/[0.08] hover:text-slate-100"
                        >
                          <Copy size={13} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveEntry(entry.queueId)}
                          aria-label={`Remove ${req.name} from queue`}
                          className="rounded p-1 text-slate-400 hover:bg-rose-400/10 hover:text-rose-200"
                        >
                          <Trash2 size={13} aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          </>
        )}
      </div>
    </section>
  );
}
