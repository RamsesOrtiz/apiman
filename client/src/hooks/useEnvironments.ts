import { useCallback, useState } from 'react';
import type { EnvironmentSummary } from '../types';

const UI_HEADERS = { 'X-Apiman-Client': 'local-ui' } as const;

/** Loads the signed-in user's environments and switches the active one. */
export function useEnvironments(onError: (message: string) => void) {
  const [environments, setEnvironments] = useState<EnvironmentSummary[]>([]);

  const loadEnvironments = useCallback(async () => {
    try {
      const res = await fetch('/api/environments', { cache: 'no-store', headers: UI_HEADERS });
      if (!res.ok) return;
      setEnvironments((await res.json()) as EnvironmentSummary[]);
    } catch { /* Environments will reload on next open. */ }
  }, []);

  const selectActiveEnvironment = useCallback(async (envId: string) => {
    // An empty id means "No env": deactivate whichever environment is currently active.
    const targetId = envId || environments.find((env) => env.isActive === 1)?.id;
    try {
      if (targetId) {
        const res = await fetch(`/api/environments/${encodeURIComponent(targetId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', ...UI_HEADERS },
          body: JSON.stringify({ isActive: Boolean(envId) }),
        });
        if (!res.ok) onError('Could not change the active environment.');
      }
    } catch {
      onError('Could not change the active environment.');
    }
    await loadEnvironments();
  }, [environments, loadEnvironments, onError]);

  const clearEnvironments = useCallback(() => setEnvironments([]), []);

  return { environments, loadEnvironments, selectActiveEnvironment, clearEnvironments };
}
