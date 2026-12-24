import { useCallback, useState } from 'react';
import type { SavedCollection, SavedSummary } from '../types';

const UI_HEADERS = { 'X-Apiman-Client': 'local-ui' } as const;

/** Manages the signed-in user's workspace, collections, and saved requests. */
export function useSavedRequests(onError: (message: string) => void) {
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [savedRequests, setSavedRequests] = useState<SavedSummary[]>([]);
  const [collections, setCollections] = useState<SavedCollection[]>([]);
  const [savedQuery, setSavedQuery] = useState('');

  const loadSavedData = useCallback(async () => {
    try {
      const response = await fetch('/api/workspaces', { cache: 'no-store', headers: UI_HEADERS });
      if (!response.ok) return;
      const rows = (await response.json()) as Array<{ id: string; isDefault: number | boolean }>;
      const workspace = rows.find((row) => row.isDefault === 1 || row.isDefault === true) ?? rows[0];
      if (!workspace) return;
      setWorkspaceId(workspace.id);
      const treeResponse = await fetch(`/api/workspaces/${encodeURIComponent(workspace.id)}/tree`, { cache: 'no-store', headers: UI_HEADERS });
      if (!treeResponse.ok) return;
      const tree = (await treeResponse.json()) as { collections?: SavedCollection[]; requests?: SavedSummary[] };
      setCollections(tree.collections ?? []);
      setSavedRequests(tree.requests ?? []);
    } catch { /* Saved requests will load on the next sign-in. */ }
  }, []);

  const moveSaved = useCallback(async (id: string, collectionId: string | null) => {
    const result = await fetch(`/api/requests/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...UI_HEADERS },
      body: JSON.stringify({ collectionId }),
    });
    if (!result.ok) {
      onError('Could not move this saved request.');
      return;
    }
    await loadSavedData();
  }, [loadSavedData, onError]);

  const duplicateSaved = useCallback(async (id: string) => {
    const result = await fetch(`/api/requests/${encodeURIComponent(id)}/duplicate`, {
      method: 'POST',
      headers: UI_HEADERS,
    });
    if (!result.ok) {
      onError('Could not duplicate this saved request.');
      return;
    }
    await loadSavedData();
  }, [loadSavedData, onError]);

  const reorderCollections = useCallback(async (orderedIds: string[]) => {
    if (!workspaceId) return;
    const previous = collections;
    const byId = new Map(collections.map((item) => [item.id, item]));
    setCollections(
      orderedIds
        .map((id, index) => {
          const item = byId.get(id);
          return item ? { ...item, sortOrder: index } : null;
        })
        .filter((item): item is SavedCollection => item !== null),
    );
    const result = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/collections/reorder`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...UI_HEADERS },
      body: JSON.stringify({ orderedIds }),
    });
    if (!result.ok) {
      setCollections(previous);
      onError('Could not reorder collections.');
      await loadSavedData();
    }
  }, [collections, loadSavedData, onError, workspaceId]);

  const reorderRequests = useCallback(async (collectionId: string | null, orderedIds: string[]) => {
    if (!workspaceId) return;
    const previous = savedRequests;
    const orderMap = new Map(orderedIds.map((id, index) => [id, index]));
    setSavedRequests(
      savedRequests
        .map((item) => {
          const nextOrder = orderMap.get(item.id);
          return nextOrder !== undefined ? { ...item, collectionId, sortOrder: nextOrder } : item;
        })
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    );
    const result = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/requests/reorder`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...UI_HEADERS },
      body: JSON.stringify({ collectionId, orderedIds }),
    });
    if (!result.ok) {
      setSavedRequests(previous);
      onError('Could not reorder saved requests.');
      await loadSavedData();
    }
  }, [loadSavedData, onError, savedRequests, workspaceId]);

  return {
    workspaceId,
    savedRequests,
    collections,
    savedQuery,
    setSavedQuery,
    loadSavedData,
    moveSaved,
    duplicateSaved,
    reorderCollections,
    reorderRequests,
  };
}
