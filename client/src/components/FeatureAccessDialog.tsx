import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ListOrdered, LockKeyhole, Search, ShieldCheck, X } from 'lucide-react';
import type { AdminUser, FeatureDescriptor, FeatureKey } from '../types';
import { FeatureManagerDialog } from './FeatureManagerDialog';
import { ModalFrame } from './Modal';

const UI_HEADERS = { 'X-Apiman-Client': 'local-ui' } as const;

function sameKeySet(a: readonly FeatureKey[], b: readonly FeatureKey[]): boolean {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every((key) => setB.has(key));
}

/** Admin dialog for managing per-user Feature Access using a user dropdown and right-side feature panel. */
export function FeatureAccessDialog({
  currentUserId,
  onOrderSaved,
  onClose,
}: {
  currentUserId: string | null;
  onOrderSaved?: (nextOrder: FeatureKey[]) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const filterInputRef = useRef<HTMLInputElement>(null);
  const [managerOpen, setManagerOpen] = useState(false);
  const [catalog, setCatalog] = useState<FeatureDescriptor[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string>('');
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
      setSelectedUserId((current) => {
        if (current && nextUsers.some((u) => u.id === current)) return current;
        const firstRegular = nextUsers.find((u) => u.role !== 'admin');
        return firstRegular?.id ?? nextUsers[0]?.id ?? '';
      });
      setError('');
    } catch {
      setError('Could not load feature access settings.');
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const normalizedQuery = filterQuery.trim().toLowerCase();
  const visibleUsers = normalizedQuery
    ? users.filter((user) => `${user.displayName} ${user.username} ${user.role}`.toLowerCase().includes(normalizedQuery))
    : users;

  // Keep dropdown selection pointing at a visible user when filtering.
  useEffect(() => {
    if (visibleUsers.length === 0) return;
    if (!visibleUsers.some((u) => u.id === selectedUserId)) {
      setSelectedUserId(visibleUsers[0]!.id);
    }
  }, [visibleUsers, selectedUserId]);

  const selectedUser = visibleUsers.find((u) => u.id === selectedUserId) ?? visibleUsers[0] ?? null;
  const isAdmin = selectedUser?.role === 'admin';
  const isSelf = selectedUser !== null && currentUserId !== null && selectedUser.id === currentUserId;
  const locked = isAdmin || isSelf;
  const savedFeatures = selectedUser?.features ?? [];
  const draftFeatures = selectedUser ? (drafts[selectedUser.id] ?? savedFeatures) : [];
  const dirty = selectedUser !== null && !locked && !sameKeySet(savedFeatures, draftFeatures);
  const busy = selectedUser !== null && savingId === selectedUser.id;
  const enabledCount = isAdmin ? catalog.length : draftFeatures.length;

  function toggleFeature(userId: string, key: FeatureKey) {
    setStatus('');
    setDrafts((current) => {
      const list = current[userId] ?? [];
      const next = list.includes(key) ? list.filter((item) => item !== key) : [...list, key];
      return { ...current, [userId]: next };
    });
  }

  function setAllForSelected(enable: boolean) {
    if (!selectedUser || locked || busy) return;
    setStatus('');
    setDrafts((current) => ({
      ...current,
      [selectedUser.id]: enable ? catalog.map((f) => f.key) : [],
    }));
  }

  function resetSelected() {
    if (!selectedUser || locked) return;
    setStatus('');
    setDrafts((current) => ({
      ...current,
      [selectedUser.id]: [...(selectedUser.features ?? [])],
    }));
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

  return (
    <ModalFrame
      open
      role="dialog"
      labelledBy={titleId}
      onClose={onClose}
      initialFocusRef={closeBtnRef}
      className="panel flex max-h-[min(85dvh,760px)] w-full max-w-4xl flex-col overflow-hidden shadow-2xl"
    >
      <header className="panel-heading flex h-12 shrink-0 items-center justify-between gap-2 px-4">
        <h2 id={titleId} className="inline-flex items-center gap-2 font-semibold text-slate-100">
          <LockKeyhole size={15} className="text-sky-300" aria-hidden="true" />
          Feature Access
        </h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="secondary-button !min-h-[32px] text-xs"
            onClick={() => setManagerOpen(true)}
          >
            <ListOrdered size={14} aria-hidden="true" /> <span className="hidden sm:inline">Feature Manager</span>
          </button>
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

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <p className="mb-3 text-xs leading-5 text-slate-400">
          Select a user on the left to inspect and update their feature permissions on the right. Administrators always retain full access. Revoking a feature ends that user&apos;s active sessions immediately.
        </p>

        {error && <p role="alert" className="mb-3 rounded border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">{error}</p>}
        {status && <p role="status" className="mb-3 rounded border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100">{status}</p>}

        {users.length === 0 && !error ? (
          <p className="py-8 text-center text-xs text-slate-500">Loading users…</p>
        ) : visibleUsers.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-400">No users match &ldquo;{filterQuery.trim()}&rdquo;.</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,38%)_minmax(0,62%)]">
            {/* Left: User dropdown & summary */}
            <div className="space-y-3">
              <label className="block space-y-1.5 text-xs">
                <span className="font-semibold uppercase tracking-wide text-slate-300">
                  Users ({visibleUsers.length})
                </span>
                <select
                  aria-label="Select user"
                  value={selectedUser?.id ?? ''}
                  onChange={(e) => {
                    setSelectedUserId(e.target.value);
                    setStatus('');
                  }}
                  className="form-input !h-10 w-full text-xs"
                >
                  {visibleUsers.map((user) => (
                    <option key={user.id} value={user.id} className="bg-slate-900 text-slate-200">
                      {user.displayName} (@{user.username}) — {user.role}
                      {user.isActive === 0 ? ' [Disabled]' : ''}
                    </option>
                  ))}
                </select>
              </label>

              {selectedUser && (
                <div className="rounded-lg border border-white/10 bg-[var(--surface-inset)] p-3 text-xs">
                  <p className="truncate text-sm font-semibold text-slate-100">{selectedUser.displayName}</p>
                  <p className="truncate text-slate-400">@{selectedUser.username}</p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${isAdmin ? 'bg-emerald-500/15 text-emerald-200' : 'bg-slate-600/40 text-slate-200'}`}>
                      {isAdmin ? 'Admin' : 'User'}
                    </span>
                    <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${selectedUser.isActive === 1 ? 'bg-sky-500/15 text-sky-200' : 'bg-rose-500/15 text-rose-200'}`}>
                      {selectedUser.isActive === 1 ? 'Active' : 'Disabled'}
                    </span>
                    {isSelf && (
                      <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[11px] font-medium text-sky-200">
                        You
                      </span>
                    )}
                    <span className="ml-auto text-[11px] text-slate-400">
                      {enabledCount} / {catalog.length} enabled
                    </span>
                  </div>
                  {isAdmin && (
                    <p className="mt-2.5 inline-flex items-center gap-1.5 text-[11px] text-emerald-200">
                      <ShieldCheck size={13} aria-hidden="true" /> Administrators always retain full access.
                    </p>
                  )}
                  {!isAdmin && isSelf && (
                    <p className="mt-2.5 text-[11px] text-amber-200">
                      You cannot edit your own feature permissions.
                    </p>
                  )}
                  {dirty && (
                    <p className="mt-2.5 text-[11px] text-amber-200">
                      Unsaved changes for @{selectedUser.username}.
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Right: Features for selected user */}
            {selectedUser && (
              <section
                aria-label={`Feature access for ${selectedUser.username}`}
                className="flex flex-col rounded-lg border border-white/10 bg-[var(--surface-inset)] p-3"
              >
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                    Features ({enabledCount}/{catalog.length})
                  </h3>
                  {!locked && (
                    <div className="flex items-center gap-2 text-[11px]">
                      <button type="button" disabled={busy} onClick={() => setAllForSelected(true)} className="text-button">
                        Enable all
                      </button>
                      <span className="text-slate-600">·</span>
                      <button type="button" disabled={busy} onClick={() => setAllForSelected(false)} className="text-button">
                        Disable all
                      </button>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  {catalog.map((feature) => {
                    const checked = isAdmin ? true : draftFeatures.includes(feature.key);
                    return (
                      <label
                        key={feature.key}
                        className={`flex items-start gap-2.5 rounded-md border px-3 py-2 text-xs transition ${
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
                          onChange={() => toggleFeature(selectedUser.id, feature.key)}
                          aria-label={`${feature.label} access for ${selectedUser.username}`}
                          className="mt-0.5 accent-sky-400"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold">{feature.label}</span>
                            {feature.globallyEnabled === false && (
                              <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-200 ring-1 ring-rose-400/30">
                                Off globally
                              </span>
                            )}
                            <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                              {feature.enforcement === 'server+ui' ? 'Server + UI' : 'UI'}
                            </span>
                          </span>
                          <span className="mt-0.5 block text-[11px] leading-4 text-slate-400">
                            {feature.description}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>

                {!locked && (
                  <div className="mt-3 flex items-center justify-end gap-2 border-t border-white/[0.08] pt-3">
                    <button
                      type="button"
                      disabled={!dirty || busy}
                      onClick={resetSelected}
                      className="secondary-button !min-h-[30px] !px-2.5 text-xs disabled:!cursor-not-allowed disabled:opacity-45"
                    >
                      Reset
                    </button>
                    <button
                      type="button"
                      disabled={!dirty || busy}
                      onClick={() => void saveUser(selectedUser)}
                      className="send-button inline-flex min-h-[30px] items-center rounded-md px-3 text-xs font-semibold text-white disabled:!cursor-not-allowed disabled:opacity-45"
                    >
                      {busy ? 'Saving…' : 'Save'}
                    </button>
                  </div>
                )}
              </section>
            )}
          </div>
        )}
      </div>

      <footer className="panel-footer flex shrink-0 items-center justify-end px-4">
        <button type="button" className="secondary-button !min-h-[30px] text-xs" onClick={onClose}>Done</button>
      </footer>
      {managerOpen && (
        <FeatureManagerDialog
          catalog={catalog}
          onOrderSaved={(nextOrder) => {
            onOrderSaved?.(nextOrder);
            void loadData();
          }}
          onClose={() => setManagerOpen(false)}
        />
      )}
    </ModalFrame>
  );
}
