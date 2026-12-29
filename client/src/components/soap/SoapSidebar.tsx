import { useMemo, useState } from 'react';
import { Code2, History, Save, Search, Trash2, X } from 'lucide-react';
import { statusMeta } from '../../utils/http';

export interface SoapHistorySummary {
  id: string;
  method: 'GET' | 'POST';
  url: string;
  wsdlUrl: string | null;
  status: number;
  timeMs: number;
  createdAt: string;
}

export interface SoapSavedSummary {
  id: string;
  name: string;
  method: 'GET' | 'POST';
  url: string;
  wsdlUrl: string | null;
  updatedAt: string;
}

function shortUrlLabel(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.host}${parsed.pathname}${parsed.search}`;
  } catch {
    return rawUrl;
  }
}

export function SoapSidebar({
  activeTab,
  onTabChange,
  history,
  saved,
  selectedHistoryId,
  selectedSavedId,
  loading,
  onSelectHistory,
  onDeleteHistory,
  onClearHistory,
  onSelectSaved,
  onDeleteSaved,
  onClose,
}: {
  activeTab: 'History' | 'Saved';
  onTabChange: (tab: 'History' | 'Saved') => void;
  history: SoapHistorySummary[];
  saved: SoapSavedSummary[];
  selectedHistoryId: string | null;
  selectedSavedId: string | null;
  loading: boolean;
  onSelectHistory: (id: string) => void;
  onDeleteHistory: (id: string) => void;
  onClearHistory: () => void;
  onSelectSaved: (id: string) => void;
  onDeleteSaved: (id: string) => void;
  onClose?: () => void;
}) {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();

  const filteredHistory = useMemo(
    () =>
      needle
        ? history.filter(
            (item) =>
              item.url.toLowerCase().includes(needle) ||
              item.method.toLowerCase().includes(needle) ||
              (item.wsdlUrl?.toLowerCase().includes(needle) ?? false),
          )
        : history,
    [history, needle],
  );

  const filteredSaved = useMemo(
    () =>
      needle
        ? saved.filter(
            (item) =>
              item.name.toLowerCase().includes(needle) ||
              item.url.toLowerCase().includes(needle) ||
              item.method.toLowerCase().includes(needle) ||
              (item.wsdlUrl?.toLowerCase().includes(needle) ?? false),
          )
        : saved,
    [saved, needle],
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-white/[0.08] px-2">
        <div role="tablist" aria-label="SOAP sidebar tabs" className="inline-flex gap-1">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'History'}
            onClick={() => onTabChange('History')}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium ${
              activeTab === 'History' ? 'bg-slate-700/80 text-white' : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <History size={12} aria-hidden="true" /> History
            <span className="text-[10px] text-slate-400">{history.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'Saved'}
            onClick={() => onTabChange('Saved')}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium ${
              activeTab === 'Saved' ? 'bg-slate-700/80 text-white' : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Save size={12} aria-hidden="true" /> Saved
            <span className="text-[10px] text-slate-400">{saved.length}</span>
          </button>
        </div>
        {onClose && (
          <button type="button" aria-label="Close SOAP sidebar" onClick={onClose} className="icon-button !h-7 !w-7">
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="shrink-0 space-y-2 border-b border-white/[0.08] p-2">
        <div className="relative">
          <Search
            size={13}
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={activeTab === 'History' ? 'Filter SOAP history…' : 'Filter saved SOAP…'}
            aria-label={activeTab === 'History' ? 'Filter SOAP history' : 'Filter saved SOAP requests'}
            className="form-input !h-8 w-full pl-8 pr-2 text-xs"
          />
        </div>
        {activeTab === 'History' && history.length > 0 && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClearHistory}
              className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-slate-400 hover:bg-rose-400/10 hover:text-rose-200"
            >
              <Trash2 size={11} aria-hidden="true" /> Clear all
            </button>
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {loading ? (
          <p className="py-6 text-center text-xs text-slate-400">Loading…</p>
        ) : activeTab === 'History' ? (
          filteredHistory.length === 0 ? (
            <p className="px-2 py-6 text-center text-xs text-slate-400">
              {history.length === 0 ? 'No SOAP history yet.' : 'No matching history entries.'}
            </p>
          ) : (
            <ul className="space-y-1" aria-label="SOAP request history">
              {filteredHistory.map((item) => {
                const active = selectedHistoryId === item.id;
                return (
                  <li key={item.id} className="group relative flex items-center">
                    <button
                      type="button"
                      onClick={() => onSelectHistory(item.id)}
                      className={`w-full rounded-lg border px-2 py-1.5 pr-8 text-left transition ${
                        active
                          ? 'border-sky-400/40 bg-sky-500/10 text-slate-100'
                          : 'border-transparent hover:border-white/10 hover:bg-white/[0.04] text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-bold text-sky-300">{item.method}</span>
                        <span className={`rounded px-1 py-px text-[10px] font-semibold ring-1 ${statusMeta(item.status).className}`}>
                          {item.status}
                        </span>
                        <span className="ml-auto text-[10px] text-slate-500">{item.timeMs} ms</span>
                      </div>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-slate-300" title={item.url}>
                        {shortUrlLabel(item.url)}
                      </p>
                      {item.wsdlUrl && (
                        <p className="mt-0.5 flex items-center gap-1 truncate text-[10px] text-slate-500" title={item.wsdlUrl}>
                          <Code2 size={10} aria-hidden="true" className="shrink-0 text-sky-400/70" />
                          <span className="truncate">WSDL</span>
                        </p>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteHistory(item.id)}
                      aria-label={`Delete SOAP history entry ${shortUrlLabel(item.url)}`}
                      className="absolute right-1.5 rounded p-1 text-slate-500 opacity-70 hover:bg-rose-400/10 hover:text-rose-200 hover:opacity-100"
                    >
                      <Trash2 size={12} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )
        ) : filteredSaved.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-slate-400">
            {saved.length === 0 ? 'No saved SOAP requests yet.' : 'No matching saved requests.'}
          </p>
        ) : (
          <ul className="space-y-1" aria-label="Saved SOAP requests">
            {filteredSaved.map((item) => {
              const active = selectedSavedId === item.id;
              return (
                <li key={item.id} className="group relative flex items-center">
                  <button
                    type="button"
                    onClick={() => onSelectSaved(item.id)}
                    className={`w-full rounded-lg border px-2 py-1.5 pr-8 text-left transition ${
                      active
                        ? 'border-sky-400/40 bg-sky-500/10 text-slate-100'
                        : 'border-transparent hover:border-white/10 hover:bg-white/[0.04] text-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-bold text-sky-300">{item.method}</span>
                      <span className="truncate text-xs font-medium text-slate-100">{item.name}</span>
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-slate-400" title={item.url}>
                      {shortUrlLabel(item.url)}
                    </p>
                    {item.wsdlUrl && (
                      <p className="mt-0.5 flex items-center gap-1 truncate text-[10px] text-sky-300/80" title={item.wsdlUrl}>
                        <Code2 size={10} aria-hidden="true" className="shrink-0" />
                        <span className="truncate">WSDL linked</span>
                      </p>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteSaved(item.id)}
                    aria-label={`Delete saved SOAP request ${item.name}`}
                    className="absolute right-1.5 rounded p-1 text-slate-500 opacity-70 hover:bg-rose-400/10 hover:text-rose-200 hover:opacity-100"
                  >
                    <Trash2 size={12} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
