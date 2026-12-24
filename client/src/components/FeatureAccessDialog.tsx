import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { LockKeyhole, Search, ShieldCheck, X } from 'lucide-react';
import type { AdminUser, FeatureDescriptor, FeatureKey } from '../types';
import { ModalFrame } from './Modal';
import { IconButton } from './ui';

const UI_HEADERS = { 'X-Apiman-Client': 'local-ui' } as const;

function sameKeySet(a: readonly FeatureKey[], b: readonly FeatureKey[]): boolean {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every((key) => setB.has(key));
}

/** Admin dialog for managing per-user Feature Access (Workbench, Compare, Web Token, and future features). */
export function FeatureAccessDialog({
  currentUserId,
  onClose,
}: {
  currentUserId: string | null;
  onClose: () => void;
}) {
  const titleId = useId();
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const filterInputRef = useRef<HTMLInputElement>(null);
  const [catalog, setCatalog] = useState<FeatureDescriptor[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [drafts, setDrafts] = useState<Record<string, FeatureKey[]>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterQuery, setFilterQuery] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  const loadData = useCallback(async () => {
    try {
      const [catalogRes, usersRes] = await Promise.all([
        fetch('/api/admin/features', { cache: 'no-store', headers: UI_HEADERS }),
        fetch('/api/admin/users', { cache: 'no-store', headers: UI_HEADERS }),
      ]);
      if (!catalogRes.ok || !usersRes.ok) {
        setError('Could not load feature access settings.');
        return;
      }
      const nextCatalog = (await catalogRes.json()) as FeatureDescriptor[];
      const nextUsers = (await usersRes.json()) as AdminUser[];
      setCatalog(nextCatalog);
      setUsers(nextUsers);
      const nextDrafts: Record<string, FeatureKey[]> = {};
      for (const user of nextUsers) {
        nextDrafts[user.id] = [...(user.features ?? [])];
      }
      setDrafts(nextDrafts);
      setError('');
    } catch {
      setError('Could not load feature access settings.');
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function toggleFeature(userId: string, key: FeatureKey) {
    setStatus('');
    setDrafts((current) => {
      const list = current[userId] ?? [];
      const next = list.includes(key) ? list.filter((item) => item !== key) : [...list, key];
      return { ...current, [userId]: next };
    });
  }

  async function saveUser(user: AdminUser) {
    const nextFeatures = drafts[user.id] ?? [];
    setSavingId(user.id);
    setError('');
    setStatus('');
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(user.id)}/features`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...UI_HEADERS },
        body: JSON.stringify({ features: nextFeatures }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string; features?: FeatureKey[]; revoked?: FeatureKey[] };
      if (!res.ok) throw new Error(payload.error ?? 'Could not update feature access.');
      const saved = payload.features ?? nextFeatures;
      setUsers((rows) => rows.map((row) => (row.id === user.id ? { ...row, features: saved } : row)));
      setDrafts((current) => ({ ...current, [user.id]: [...saved] }));
      const revokedNote = payload.revoked && payload.revoked.length > 0 ? ' Active sessions were revoked.' : '';
      setStatus(`Updated feature access for @${user.username}.${revokedNote}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update feature access.');
    } finally {
      setSavingId(null);
    }
  }

  function toggleFilter() {
    setFilterOpen((open) => {
      const next = !open;
      if (next) {
        window.requestAnimationFrame(() => filterInputRef.current?.focus());
      } else {
        setFilterQuery('');
      }
      return next;
    });
  }

  const normalizedQuery = filterQuery.trim().toLowerCase();
  const visibleUsers = normalizedQuery
    ? users.filter((user) => `${user.displayName} ${user.username} ${user.role}`.toLowerCase().includes(normalizedQuery))
    : users;

  return (
    <ModalFrame
      open
      role="dialog"
      labelledBy={titleId}
      onClose={onClose}
      initialFocusRef={closeBtnRef}
      className="panel flex max-h-[min(85dvh,760px)] w-full max-w-3xl flex-col overflow-hidden shadow-2xl"
    >
      <header className="panel-heading flex h-12 shrink-0 items-center justify-between gap-2 px-4">
        <h2 id={titleId} className="inline-flex items-center gap-2 font-semibold text-slate-100">
          <LockKeyhole size={15} className="text-sky-300" aria-hidden="true" />
          Feature Access
        </h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            className={`secondary-button !min-h-[32px] text-xs ${filterOpen ? 'bg-white/10' : ''}`}
            aria-expanded={filterOpen}
            aria-controls="feature-access-filter-bar"
            onClick={toggleFilter}
          >
            <Search size={14} aria-hidden="true" /> <span className="hidden sm:inline">Filter</span>
          </button>
          <button ref={closeBtnRef} type="button" aria-label="Close feature access" className="icon-button" onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      </header>
      {filterOpen && (
        <div id="feature-access-filter-bar" className="shrink-0 border-b border-white/10 px-4 py-2">
          <label className="search-box flex items-center gap-2 rounded-md px-2.5">
            <Search size={15} className="shrink-0 text-slate-400" aria-hidden="true" />
            <span className="sr-only">Filter users in feature access</span>
            <input
              ref={filterInputRef}
              type="search"
              value={filterQuery}
              onChange={(event) => setFilterQuery(event.target.value)}
              placeholder="Filter by name, @username, or role"
              className="h-9 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
            />
            {filterQuery && (
              <button type="button" aria-label="Clear feature access filter" onClick={() => setFilterQuery('')} className="rounded p-1 text-slate-400 hover:text-slate-100">
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </label>
        </div>
      )}

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        <p className="text-xs leading-5 text-slate-400">
          Control which tabs and capabilities each user can access. Administrators always retain full access. Revoking a feature ends that user&apos;s active sessions immediately.
        </p>

        {error && <p role="alert" className="rounded border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">{error}</p>}
        {status && <p role="status" className="rounded border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100">{status}</p>}

        <div className="space-y-2.5">
          {visibleUsers.map((user) => {
            const isAdmin = user.role === 'admin';
            const isSelf = currentUserId !== null && user.id === currentUserId;
            const locked = isAdmin || isSelf;
            const savedFeatures = user.features ?? [];
            const draftFeatures = drafts[user.id] ?? savedFeatures;
            const dirty = !locked && !sameKeySet(savedFeatures, draftFeatures);
            const busy = savingId === user.id;

            return (
              <section key={user.id} aria-label={`Feature access for ${user.username}`} className="rounded-lg border border-white/10 bg-[var(--surface-inset)] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-100">
                      {user.displayName} <span className="text-slate-400">@{user.username}</span>
                      {isSelf && <span className="ml-1.5 rounded bg-sky-500/15 px-1.5 py-0.5 text-[11px] font-medium text-sky-200">You</span>}
                      {isAdmin && (
                        <span className="ml-1.5 inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-medium text-emerald-200">
                          <ShieldCheck size={11} aria-hidden="true" /> Full access
                        </span>
                      )}
                    </p>
                  </div>
                  {!locked && (
                    <button
                      type="button"
                      disabled={!dirty || busy}
                      onClick={() => void saveUser(user)}
                      className="send-button inline-flex min-h-[30px] items-center rounded-md px-3 text-xs font-semibold text-white disabled:!cursor-not-allowed disabled:opacity-45"
                    >
                      {busy ? 'Saving…' : 'Save'}
                    </button>
                  )}
                </div>

                <div className="mt-2.5 flex flex-wrap gap-2">
                  {catalog.map((feature) => {
                    const checked = isAdmin ? true : draftFeatures.includes(feature.key);
                    return (
                      <label
                        key={feature.key}
                        title={feature.description}
                        className={`inline-flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs ${
                          locked
                            ? 'cursor-not-allowed border-white/[0.06] text-slate-400'
                            : checked
                              ? 'cursor-pointer border-sky-400/35 bg-sky-500/10 text-slate-100'
                              : 'cursor-pointer border-white/10 text-slate-300 hover:bg-white/[0.04]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={locked || busy}
                          onChange={() => toggleFeature(user.id, feature.key)}
                          aria-label={`${feature.label} access for ${user.username}`}
                          className="accent-sky-400"
                        />
                        <span className="font-medium">{feature.label}</span>
                      </label>
                    );
                  })}
                </div>
              </section>
            );
          })}
          {users.length === 0 && !error && (
            <p className="py-6 text-center text-xs text-slate-500">Loading users…</p>
          )}
          {visibleUsers.length === 0 && users.length > 0 && (
            <p className="py-6 text-center text-xs text-slate-400">No users match &ldquo;{filterQuery.trim()}&rdquo;.</p>
          )}
        </div>
      </div>
      <footer className="panel-footer flex shrink-0 items-center justify-end px-4">
        <IconButton label="Close" onClick={onClose} className="!hidden"><X size={16} /></IconButton>
        <button type="button" className="secondary-button !min-h-[30px] text-xs" onClick={onClose}>Done</button>
      </footer>
    </ModalFrame>
  );
}
