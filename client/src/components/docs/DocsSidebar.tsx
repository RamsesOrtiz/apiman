import { Copy, FilePlus2, Pin, Search, Trash2, X } from 'lucide-react';
import type { DocSummary } from './docStyles';

export function DocsSidebar({
  docs,
  maxDocs,
  selectedId,
  searchQuery,
  onSearchChange,
  sortMode,
  onSortChange,
  allTags,
  activeTag,
  onTagChange,
  loading,
  onNewDoc,
  onSelectDoc,
  onDuplicateDoc,
  onDeleteDoc,
  onClose,
}: {
  docs: DocSummary[];
  maxDocs: number;
  selectedId: string | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  sortMode: 'updated' | 'title';
  onSortChange: (mode: 'updated' | 'title') => void;
  allTags: string[];
  activeTag: string;
  onTagChange: (tag: string) => void;
  loading: boolean;
  onNewDoc: () => void;
  onSelectDoc: (id: string) => void;
  onDuplicateDoc: (id: string) => void;
  onDeleteDoc: (doc: DocSummary) => void;
  onClose?: () => void;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-white/[0.08] px-3">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-300">
          Saved Docs ({docs.length}/{maxDocs})
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onNewDoc}
            disabled={docs.length >= maxDocs}
            title="New document"
            className="secondary-button !min-h-[26px] !px-2 text-[11px] disabled:opacity-45"
          >
            <FilePlus2 size={12} aria-hidden="true" /> New
          </button>
          {onClose && (
            <button type="button" aria-label="Close docs sidebar" onClick={onClose} className="icon-button !h-7 !w-7">
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="shrink-0 space-y-2 border-b border-white/[0.08] p-2">
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search size={13} aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search docs…"
              aria-label="Search documents"
              className="form-input !h-8 w-full pl-8 pr-2 text-xs"
            />
          </div>
          <select
            aria-label="Sort documents"
            value={sortMode}
            onChange={(e) => onSortChange(e.target.value === 'title' ? 'title' : 'updated')}
            className="form-input !h-8 w-[84px] shrink-0 px-1.5 text-[11px]"
          >
            <option value="updated" className="bg-slate-900">Recent</option>
            <option value="title" className="bg-slate-900">A–Z</option>
          </select>
        </div>

        {allTags.length > 0 && (
          <div className="flex flex-wrap gap-1" role="group" aria-label="Filter docs by tag">
            <button
              type="button"
              aria-pressed={activeTag === ''}
              onClick={() => onTagChange('')}
              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                activeTag === '' ? 'bg-sky-500/25 text-sky-100 ring-1 ring-sky-400/40' : 'bg-white/[0.06] text-slate-400 hover:text-slate-200'
              }`}
            >
              All
            </button>
            {allTags.map((tag) => (
              <button
                key={tag}
                type="button"
                aria-pressed={activeTag === tag}
                onClick={() => onTagChange(activeTag === tag ? '' : tag)}
                className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                  activeTag === tag ? 'bg-sky-500/25 text-sky-100 ring-1 ring-sky-400/40' : 'bg-white/[0.06] text-slate-400 hover:text-slate-200'
                }`}
              >
                #{tag}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {loading ? (
          <p className="py-6 text-center text-xs text-slate-400">Loading docs…</p>
        ) : docs.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-slate-400">
            No documents yet. Click <strong>New</strong> to start writing.
          </p>
        ) : (
          <ul className="space-y-1" aria-label="Saved documents">
            {docs.map((doc) => {
              const active = selectedId === doc.id;
              return (
                <li
                  key={doc.id}
                  className={`group rounded-lg border p-2 transition ${
                    active
                      ? 'border-sky-400/40 bg-sky-500/10 text-slate-100'
                      : 'border-transparent hover:border-white/10 hover:bg-white/[0.04] text-slate-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-1.5">
                    <button type="button" onClick={() => onSelectDoc(doc.id)} className="min-w-0 flex-1 text-left">
                      <p className="flex items-center gap-1 truncate text-xs font-medium text-slate-100">
                        {doc.isPinned && <Pin size={11} aria-label="Pinned" className="shrink-0 text-amber-300" />}
                        <span className="truncate">{doc.title}</span>
                      </p>
                      <p className="mt-0.5 text-[10px] text-slate-500">
                        {new Date(doc.updatedAt).toLocaleDateString()}
                        {doc.tags.length > 0 && ` · ${doc.tags.slice(0, 2).map((t) => `#${t}`).join(' ')}`}
                      </p>
                    </button>
                    <div className="flex shrink-0 items-center gap-0.5 opacity-80 group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={() => onDuplicateDoc(doc.id)}
                        aria-label={`Duplicate doc ${doc.title}`}
                        title="Duplicate"
                        className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-slate-100"
                      >
                        <Copy size={11} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteDoc(doc)}
                        aria-label={`Delete doc ${doc.title}`}
                        title="Delete"
                        className="rounded p-1 text-slate-400 hover:bg-rose-400/10 hover:text-rose-200"
                      >
                        <Trash2 size={11} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
