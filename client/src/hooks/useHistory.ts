import { useCallback, useMemo, useState } from 'react';
import type { HistoryItem, HttpMethod } from '../types';

const UI_HEADERS = { 'X-Apiman-Client': 'local-ui' } as const;

/** Manages the signed-in user's request history list and filtering. */
export function useHistory() {
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [query, setQuery] = useState('');
  const [selectedHistoryId, setSelectedHistoryId] = useState<string | null>(null);
  const [selectedHistoryTruncated, setSelectedHistoryTruncated] = useState(false);

  const loadHistory = useCallback(async () => {
    try {
      const result = await fetch('/api/history?limit=100', { cache: 'no-store', headers: UI_HEADERS });
      if (!result.ok) return;
      const rows = (await result.json()) as Array<{
        id: string;
        method: HttpMethod;
        url: string;
        responseStatus: number;
        responseTimeMs: number;
      }>;
      setHistory(rows.map((row) => ({ id: row.id, method: row.method, url: row.url, status: row.responseStatus, timeMs: row.responseTimeMs })));
    } catch { /* History remains available after the next successful load. */ }
  }, []);

  const filteredHistory = useMemo(() => {
    const term = query.trim().toLowerCase();
    return term
      ? history.filter((item) => `${item.method} ${item.url}`.toLowerCase().includes(term))
      : history;
  }, [history, query]);

  const prependHistory = useCallback((entry: HistoryItem) => {
    setHistory((items) => [entry, ...items].slice(0, 100));
  }, []);

  const clearHistoryState = useCallback(() => {
    setHistory([]);
    setSelectedHistoryId(null);
    setSelectedHistoryTruncated(false);
  }, []);

  return {
    history,
    setHistory,
    filteredHistory,
    query,
    setQuery,
    selectedHistoryId,
    setSelectedHistoryId,
    selectedHistoryTruncated,
    setSelectedHistoryTruncated,
    loadHistory,
    prependHistory,
    clearHistoryState,
  };
}
