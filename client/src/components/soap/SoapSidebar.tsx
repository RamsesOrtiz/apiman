import { useMemo, useState } from 'react';
import { Clock3, Download, Trash2, X } from 'lucide-react';
import type { SavedCollection, SavedSummary } from '../../types';
import { splitUrl } from '../../utils/http';
import { RailTabs, SavedPanel } from '../Sidebar';
import { HistoryItemRow, RailSearchBox } from '../rail/RailPrimitives';
import { IconButton } from '../ui';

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
  collectionId: string | null;
  sortOrder: number;
  updatedAt: string;
}

export function SoapSidebar({
  activeTab,
  onTabChange,
  history,
  saved,
  collections,
  selectedHistoryId,
  selectedSavedId,
  loading,
  onSelectHistory,
  onDeleteHistory,
  onClearHistory,
  onExportHistory,
  onSelectSaved,
  onDuplicateSaved,
  onDeleteSaved,
  onMoveSaved,
  onReorderCollections,
  onReorderRequests,
  onRenameCollection,
  onDeleteCollection,
  onAddCollection,
  onClose,
}: {
  activeTab: 'History' | 'Saved';
  onTabChange: (tab: 'History' | 'Saved') => void;
  history: SoapHistorySummary[];
  saved: SoapSavedSummary[];
  collections: SavedCollection[];
  selectedHistoryId: string | null;
  selectedSavedId: string | null;
  loading: boolean;
  onSelectHistory: (id: string) => void;
  onDeleteHistory: (id: string) => void;
  onClearHistory: () => void;
  onExportHistory: () => void;
  onSelectSaved: (id: string) => void;
  onDuplicateSaved: (id: string) => void;
  onDeleteSaved: (id: string) => void;
  onMoveSaved: (id: string, collectionId: string | null) => void;
  onReorderCollections: (orderedIds: string[]) => void;
  onReorderRequests: (collectionId: string | null, orderedIds: string[]) => void;
  onRenameCollection: (id: string) => void;
  onDeleteCollection: (id: string) => void;
  onAddCollection: () => void;
  onClose?: () => void;
}) {
  const [historyQuery, setHistoryQuery] = useState('');
  const [savedQuery, setSavedQuery] = useState('');
  const needle = historyQuery.trim().toLowerCase();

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

  const savedAsSummary: SavedSummary[] = useMemo(
    () =>
      saved.map((item) => ({
        id: item.id,
        name: item.name,
        method: item.method,
        url: item.url,
        collectionId: item.collectionId ?? null,
        sortOrder: item.sortOrder ?? 0,
      })),
    [saved],
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <RailTabs active={activeTab} onChange={onTabChange} />

      {activeTab === 'History' ? (
        <>
          <div className="flex h-12 shrink-0 items-center justify-between gap-2 pl-4 pr-2">
            <h2 className="text-sm font-semibold text-slate-200">
              History {history.length > 0 && <span className="font-normal text-slate-400">({history.length})</span>}
            </h2>
            <div className="flex items-center gap-0.5">
              <IconButton label="Export history" onClick={onExportHistory} disabled={history.length === 0}>
                <Download size={16} />
              </IconButton>
              <IconButton label="Clear SOAP history" onClick={onClearHistory} disabled={history.length === 0}>
                <Trash2 size={16} />
              </IconButton>
              {onClose && (
                <IconButton label="Close SOAP sidebar" onClick={onClose}>
                  <X size={16} />
                </IconButton>
              )}
            </div>
          </div>
          <p className="shrink-0 px-4 pb-2 text-[11px] leading-4 text-slate-400">
            SOAP history is isolated from REST Workbench.
          </p>
          <RailSearchBox
            label="Filter SOAP history"
            placeholder="Filter history"
            value={historyQuery}
            onChange={setHistoryQuery}
          />
          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            {loading ? (
              <p className="py-8 text-center text-sm text-slate-400">Loading…</p>
            ) : filteredHistory.length ? (
              <ul className="space-y-0.5" aria-label="SOAP request history">
                {filteredHistory.map((item) => {
                  const { path } = splitUrl(item.url);
                  return (
                    <HistoryItemRow
                      key={item.id}
                      method={item.method}
                      url={item.url}
                      status={item.status}
                      timeMs={item.timeMs}
                      selected={selectedHistoryId === item.id}
                      wsdlUrl={item.wsdlUrl}
                      deleteLabel={`Delete SOAP history entry ${path}`}
                      onSelect={() => onSelectHistory(item.id)}
                      onDelete={() => onDeleteHistory(item.id)}
                    />
                  );
                })}
              </ul>
            ) : (
              <div className="px-3 py-8 text-center">
                <Clock3 size={18} className="mx-auto mb-2 text-slate-500" aria-hidden="true" />
                <p className="text-sm text-slate-300">{history.length ? 'No matching requests' : 'No requests yet'}</p>
                <p className="mt-1 text-xs leading-5 text-slate-400">
                  {history.length ? 'Try a different filter.' : 'SOAP requests you send appear here.'}
                </p>
              </div>
            )}
          </div>
        </>
      ) : (
        <SavedPanel
          requests={savedAsSummary}
          collections={collections}
          query={savedQuery}
          onQueryChange={setSavedQuery}
          selectedId={selectedSavedId}
          onSelect={onSelectSaved}
          onDuplicate={onDuplicateSaved}
          onDelete={onDeleteSaved}
          onMove={onMoveSaved}
          onReorderCollections={onReorderCollections}
          onReorderRequests={onReorderRequests}
          onRenameCollection={onRenameCollection}
          onDeleteCollection={onDeleteCollection}
          onAddCollection={onAddCollection}
          onClose={onClose}
        />
      )}
    </div>
  );
}
