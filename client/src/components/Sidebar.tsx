import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Clock3,
  Copy,
  Download,
  GripVertical,
  Plus,
  Rows3,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { HistoryItem, RailTab, SavedCollection, SavedSummary } from '../types';
import { methodStyles, splitUrl, statusMeta } from '../utils/http';
import { IconButton } from './ui';

export function RailTabs({ active, onChange }: { active: RailTab; onChange: (tab: RailTab) => void }) {
  return (
    <div role="tablist" aria-label="Request sidebar" className="flex border-b border-white/[0.08] px-2">
      {(['History', 'Saved'] as RailTab[]).map((tab) => (
        <button key={tab} type="button" role="tab" aria-selected={active === tab} className={`tab-button h-11 flex-1 justify-center ${active === tab ? 'tab-active' : ''}`} onClick={() => onChange(tab)}>
          {tab}
        </button>
      ))}
    </div>
  );
}

export function SavedPanel({
  requests,
  collections,
  query,
  onQueryChange,
  selectedId,
  onSelect,
  onDuplicate,
  onDelete,
  onMove,
  onReorderCollections,
  onReorderRequests,
  onRenameCollection,
  onDeleteCollection,
  onAddCollection,
  onTransfer,
  onClose,
}: {
  requests: SavedSummary[];
  collections: SavedCollection[];
  query: string;
  onQueryChange: (value: string) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onMove: (id: string, collectionId: string | null) => void;
  onReorderCollections: (orderedIds: string[]) => void;
  onReorderRequests: (collectionId: string | null, orderedIds: string[]) => void;
  onRenameCollection: (id: string) => void;
  onDeleteCollection: (id: string) => void;
  onAddCollection: () => void;
  onTransfer: () => void;
  onClose?: () => void;
}) {
  const [dragState, setDragState] = useState<{ kind: 'collection' | 'request'; id: string; collectionId: string | null } | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const normalizedQuery = query.trim().toLowerCase();
  const isFiltering = normalizedQuery.length > 0;
  const visibleRequests = isFiltering
    ? requests.filter((item) => `${item.method} ${item.name} ${item.url}`.toLowerCase().includes(normalizedQuery))
    : requests;
  const allGroups = [...collections.map((collection) => ({ id: collection.id, name: collection.name })), { id: null, name: 'Uncategorized' }];
  const groups = isFiltering
    ? allGroups.filter((group) => group.name.toLowerCase().includes(normalizedQuery) || visibleRequests.some((item) => item.collectionId === group.id))
    : allGroups;

  function swapIds(ids: string[], fromIndex: number, toIndex: number): string[] {
    if (toIndex < 0 || toIndex >= ids.length) return ids;
    const copy = [...ids];
    const [moved] = copy.splice(fromIndex, 1);
    if (moved === undefined) return ids;
    copy.splice(toIndex, 0, moved);
    return copy;
  }

  function handleCollectionDrop(targetCollectionId: string) {
    if (!dragState) return;
    if (dragState.kind === 'collection') {
      const ids = collections.map((c) => c.id);
      const fromIndex = ids.indexOf(dragState.id);
      const toIndex = ids.indexOf(targetCollectionId);
      if (fromIndex !== -1 && toIndex !== -1 && fromIndex !== toIndex) {
        onReorderCollections(swapIds(ids, fromIndex, toIndex));
      }
    } else if (dragState.kind === 'request') {
      const targetIds = requests.filter((r) => r.collectionId === targetCollectionId && r.id !== dragState.id).map((r) => r.id);
      onReorderRequests(targetCollectionId, [...targetIds, dragState.id]);
    }
    setDragState(null);
    setDropTarget(null);
  }

  function handleUncategorizedDrop() {
    if (dragState?.kind === 'request') {
      const targetIds = requests.filter((r) => r.collectionId === null && r.id !== dragState.id).map((r) => r.id);
      onReorderRequests(null, [...targetIds, dragState.id]);
    }
    setDragState(null);
    setDropTarget(null);
  }

  function handleRequestDrop(targetCollectionId: string | null, targetRequestId: string) {
    if (!dragState || dragState.kind !== 'request' || dragState.id === targetRequestId) {
      setDragState(null);
      setDropTarget(null);
      return;
    }
    const targetIds = requests.filter((r) => r.collectionId === targetCollectionId && r.id !== dragState.id).map((r) => r.id);
    const insertAt = targetIds.indexOf(targetRequestId);
    if (insertAt === -1) return;
    targetIds.splice(insertAt, 0, dragState.id);
    onReorderRequests(targetCollectionId, targetIds);
    setDragState(null);
    setDropTarget(null);
  }

  return (
    <>
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 pl-4 pr-2">
        <h2 className="text-sm font-semibold text-slate-200">Saved {requests.length > 0 && <span className="font-normal text-slate-400">({requests.length})</span>}</h2>
        <div className="flex items-center gap-1">
          <IconButton label="Export or import collections" onClick={onTransfer}><Download size={16} /></IconButton>
          <IconButton label="Add collection" onClick={onAddCollection}><Plus size={16} /></IconButton>
          {onClose && <IconButton label="Close request sidebar" onClick={onClose}><X size={16} /></IconButton>}
        </div>
      </div>
      <div className="shrink-0 px-3 pb-2">
        <label className="search-box flex items-center gap-2 rounded-md px-2.5">
          <Search size={16} className="shrink-0 text-slate-400" aria-hidden="true" />
          <span className="sr-only">Filter saved requests</span>
          <input
            type="search"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Filter saved"
            className="h-9 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
          />
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {groups.length && (visibleRequests.length || collections.length) ? groups.map((group) => {
          const entries = visibleRequests.filter((item) => item.collectionId === group.id);
          const collectionIndex = group.id !== null ? collections.findIndex((c) => c.id === group.id) : -1;
          const collectionDropKey = `col:${group.id ?? 'uncategorized'}`;
          return (
            <section key={group.id ?? 'uncategorized'} className="mb-3">
              <div
                draggable={!isFiltering && group.id !== null}
                onDragStart={(event) => {
                  if (group.id === null) return;
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('text/plain', group.id);
                  setDragState({ kind: 'collection', id: group.id, collectionId: null });
                }}
                onDragOver={(event) => {
                  if (!dragState) return;
                  if (dragState.kind === 'collection' && group.id === null) return;
                  event.preventDefault();
                  setDropTarget(collectionDropKey);
                }}
                onDragLeave={() => { if (dropTarget === collectionDropKey) setDropTarget(null); }}
                onDrop={(event) => {
                  event.preventDefault();
                  if (group.id !== null) handleCollectionDrop(group.id);
                  else handleUncategorizedDrop();
                }}
                onDragEnd={() => { setDragState(null); setDropTarget(null); }}
                className={`flex items-center justify-between gap-1 rounded px-1.5 py-1.5 ${dropTarget === collectionDropKey ? 'bg-sky-500/15 ring-1 ring-sky-400/50' : ''}`}
              >
                <div className="flex min-w-0 items-center gap-1">
                  {group.id !== null && <GripVertical size={13} className="shrink-0 cursor-grab text-slate-500 active:cursor-grabbing" aria-hidden="true" />}
                  <h3 className="truncate text-xs font-semibold uppercase tracking-wide text-slate-400">{group.name}</h3>
                </div>
                {group.id !== null && (
                  <span className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      disabled={isFiltering || collectionIndex <= 0}
                      onClick={() => onReorderCollections(swapIds(collections.map((c) => c.id), collectionIndex, collectionIndex - 1))}
                      aria-label={`Move collection ${group.name} up`}
                      className="rounded p-0.5 text-slate-400 hover:bg-white/[0.08] hover:text-slate-100 disabled:opacity-30"
                    >
                      <ArrowUp size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={isFiltering || collectionIndex >= collections.length - 1}
                      onClick={() => onReorderCollections(swapIds(collections.map((c) => c.id), collectionIndex, collectionIndex + 1))}
                      aria-label={`Move collection ${group.name} down`}
                      className="rounded p-0.5 text-slate-400 hover:bg-white/[0.08] hover:text-slate-100 disabled:opacity-30"
                    >
                      <ArrowDown size={13} aria-hidden="true" />
                    </button>
                    <button type="button" className="ml-0.5 text-[11px] text-slate-400 hover:text-slate-100" onClick={() => onRenameCollection(group.id as string)} aria-label={`Rename collection ${group.name}`}>Rename</button>
                    <button type="button" className="ml-0.5 text-[11px] text-rose-300 hover:text-rose-100" onClick={() => onDeleteCollection(group.id as string)} aria-label={`Delete collection ${group.name}`}>Delete</button>
                  </span>
                )}
              </div>
              {entries.length ? (
                <ul>
                  {entries.map((item, entryIndex) => {
                    const reqDropKey = `req:${item.id}`;
                    return (
                      <li
                        key={item.id}
                        draggable={!isFiltering}
                        onDragStart={(event) => {
                          event.stopPropagation();
                          event.dataTransfer.effectAllowed = 'move';
                          event.dataTransfer.setData('text/plain', item.id);
                          setDragState({ kind: 'request', id: item.id, collectionId: item.collectionId });
                        }}
                        onDragOver={(event) => {
                          if (!dragState || dragState.kind !== 'request' || dragState.id === item.id) return;
                          event.preventDefault();
                          event.stopPropagation();
                          setDropTarget(reqDropKey);
                        }}
                        onDragLeave={() => { if (dropTarget === reqDropKey) setDropTarget(null); }}
                        onDrop={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          handleRequestDrop(group.id, item.id);
                        }}
                        onDragEnd={() => { setDragState(null); setDropTarget(null); }}
                        className={`group relative rounded-lg ${dropTarget === reqDropKey ? 'border-t-2 border-sky-400' : ''}`}
                      >
                        <button type="button" onClick={() => onSelect(item.id)} aria-current={selectedId === item.id ? 'true' : undefined} className={`history-item flex w-full items-start gap-1.5 rounded-lg px-2 py-2 text-left ${selectedId === item.id ? 'history-selected' : ''}`}>
                          <GripVertical size={13} className="mt-1 shrink-0 cursor-grab text-slate-500 active:cursor-grabbing" aria-hidden="true" />
                          <span className={`mt-0.5 w-[50px] shrink-0 rounded px-1 py-0.5 text-center text-[11px] font-bold ring-1 ${methodStyles[item.method]}`}>{item.method}</span>
                          <span className="min-w-0 flex-1"><span className="block truncate text-sm text-slate-100">{item.name}</span><span className="block truncate font-mono text-xs text-slate-400" title={item.url}>{item.url}</span></span>
                        </button>
                        <div className="flex items-center gap-0.5 px-2 pb-1">
                          <label className="sr-only" htmlFor={`collection-${item.id}`}>Move {item.name} to collection</label>
                          <select id={`collection-${item.id}`} value={item.collectionId ?? ''} onChange={(event) => onMove(item.id, event.target.value || null)} className="min-w-0 flex-1 bg-transparent text-xs text-slate-400"><option value="">Uncategorized</option>{collections.map((collection) => <option key={collection.id} value={collection.id} className="bg-slate-900 text-slate-200">{collection.name}</option>)}</select>
                          <button
                            type="button"
                            disabled={isFiltering || entryIndex <= 0}
                            onClick={() => onReorderRequests(group.id, swapIds(entries.map((r) => r.id), entryIndex, entryIndex - 1))}
                            aria-label={`Move request ${item.name} up`}
                            className="rounded p-1 text-slate-400 hover:bg-white/[0.08] hover:text-slate-100 disabled:opacity-30"
                          >
                            <ArrowUp size={13} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={isFiltering || entryIndex >= entries.length - 1}
                            onClick={() => onReorderRequests(group.id, swapIds(entries.map((r) => r.id), entryIndex, entryIndex + 1))}
                            aria-label={`Move request ${item.name} down`}
                            className="rounded p-1 text-slate-400 hover:bg-white/[0.08] hover:text-slate-100 disabled:opacity-30"
                          >
                            <ArrowDown size={13} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDuplicate(item.id)}
                            aria-label={`Duplicate saved request ${item.name}`}
                            title="Duplicate request"
                            className="rounded p-1 text-slate-400 hover:bg-white/[0.08] hover:text-slate-100"
                          >
                            <Copy size={13} aria-hidden="true" />
                          </button>
                          <button type="button" onClick={() => onDelete(item.id)} aria-label={`Delete saved request ${item.name}`} className="rounded p-1 text-slate-400 hover:bg-rose-400/10 hover:text-rose-200"><Trash2 size={14} aria-hidden="true" /></button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="px-2.5 pb-2 text-xs text-slate-500">No requests in this collection.</p>
              )}
            </section>
          );
        }) : (
          <div className="px-3 py-8 text-center">
            <Rows3 size={18} className="mx-auto mb-2 text-slate-500" aria-hidden="true" />
            <p className="text-sm text-slate-300">{isFiltering ? 'No matching saved requests' : 'No saved requests'}</p>
            <p className="mt-1 text-xs leading-5 text-slate-400">{isFiltering ? 'Try a different filter.' : 'Use Save in the request bar to keep a request here.'}</p>
          </div>
        )}
      </div>
    </>
  );
}

export function HistoryPanel({
  items,
  total,
  query,
  selectedId,
  onQueryChange,
  onSelect,
  onExport,
  onClear,
  onDelete,
  onClose,
  autoFocus = false,
}: {
  items: HistoryItem[];
  total: number;
  query: string;
  selectedId: string | null;
  onQueryChange: (value: string) => void;
  onSelect: (item: HistoryItem) => void;
  onExport: () => void;
  onClear: () => void;
  onDelete: (id: string) => void;
  onClose?: () => void;
  autoFocus?: boolean;
}) {
  return (
    <>
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 pl-4 pr-2">
        <h2 className="text-sm font-semibold text-slate-200">
          History {total > 0 && <span className="font-normal text-slate-400">({total})</span>}
        </h2>
        <div className="flex items-center gap-0.5">
          <IconButton label="Export history" onClick={onExport} disabled={total === 0}>
            <Download size={16} />
          </IconButton>
          <IconButton label="Clear history" onClick={onClear} disabled={total === 0}>
            <Trash2 size={16} />
          </IconButton>
          {onClose && <IconButton label="Close history" onClick={onClose}><X size={16} /></IconButton>}
        </div>
      </div>
      <p className="shrink-0 px-4 pb-2 text-[11px] leading-4 text-slate-400">History is saved on this computer (last 100 requests).</p>
      <div className="shrink-0 px-3 pb-2">
        <label className="search-box flex items-center gap-2 rounded-md px-2.5">
          <Search size={16} className="shrink-0 text-slate-400" aria-hidden="true" />
          <span className="sr-only">Filter history</span>
          <input
            type="search"
            value={query}
            autoFocus={autoFocus}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Filter history"
            className="h-9 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
          />
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {items.length ? (
          <ul className="space-y-0.5">
            {items.map((item) => {
              const { host, path } = splitUrl(item.url);
              const selected = item.id === selectedId;
              const meta = statusMeta(item.status);
              return (
                <li key={item.id} className="group relative">
                  <button
                    type="button"
                    onClick={() => onSelect(item)}
                    aria-current={selected ? 'true' : undefined}
                    className={`history-item flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left ${selected ? 'history-selected' : ''}`}
                  >
                    <span className={`mt-0.5 w-[52px] shrink-0 rounded px-1 py-0.5 text-center text-[11px] font-bold ring-1 ${methodStyles[item.method]}`}>{item.method}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono text-[13px] text-slate-100" title={item.url}>{path}</span>
                      <span className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-400">
                        <span className="min-w-0 truncate">{host}</span>
                        <span aria-hidden="true">·</span>
                        <span className={`shrink-0 rounded px-1 ring-1 ${meta.className}`}>{item.status}</span>
                        <span className="shrink-0">{item.timeMs} ms</span>
                      </span>
                    </span>
                  </button>
                  <button type="button" onClick={() => onDelete(item.id)} aria-label={`Delete ${item.method} ${path} from history`} className="absolute right-2 top-2 hidden rounded p-1 text-slate-400 hover:bg-rose-400/10 hover:text-rose-200 focus-visible:block group-hover:block">
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="px-3 py-8 text-center">
            <Clock3 size={18} className="mx-auto mb-2 text-slate-500" aria-hidden="true" />
            <p className="text-sm text-slate-300">{total ? 'No matching requests' : 'No requests yet'}</p>
            <p className="mt-1 text-xs leading-5 text-slate-400">{total ? 'Try a different filter.' : 'Requests you send appear here.'}</p>
          </div>
        )}
      </div>
    </>
  );
}
