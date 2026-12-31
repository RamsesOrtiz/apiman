import { useEffect, useRef, useState, type FormEvent } from 'react';
import { KeyRound, Plus, Search, X } from 'lucide-react';
import type { AdminUser } from '../types';
import { ConfirmModal, ModalFrame } from './Modal';
import { PasswordGeneratorModal } from './PasswordGeneratorModal';
import { IconButton } from './ui';

export function UsersDialog({ currentUserId, onClose }: { currentUserId: string | null; onClose: () => void }) {
  const addUserBtnRef = useRef<HTMLButtonElement>(null);
  const filterInputRef = useRef<HTMLInputElement>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterQuery, setFilterQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'admin' | 'user'>('user');
  const [editUser, setEditUser] = useState<AdminUser | null>(null);
  const [editUsername, setEditUsername] = useState('');
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [resetUserId, setResetUserId] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [pendingDeleteUser, setPendingDeleteUser] = useState<AdminUser | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [generatorTarget, setGeneratorTarget] = useState<'standalone' | 'create' | 'reset' | null>(null);

  async function reload() {
    const result = await fetch('/api/admin/users', { cache: 'no-store', headers: { 'X-Apiman-Client': 'local-ui' } });
    if (!result.ok) { setError('Could not load users.'); return; }
    setUsers(await result.json() as AdminUser[]);
  }

  useEffect(() => { void reload(); }, []);

  async function mutate(url: string, method: string, body?: unknown, successMessage?: string): Promise<boolean> {
    setStatus('');
    const result = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    if (!result.ok) { const payload = await result.json().catch(() => ({})) as { error?: string }; setError(payload.error ?? 'User update failed.'); return false; }
    setError('');
    if (successMessage) setStatus(successMessage);
    await reload();
    return true;
  }

  async function addUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const created = await mutate(
      '/api/admin/users',
      'POST',
      {
        username: newUsername,
        displayName: newDisplayName,
        email: newEmail,
        phone: newPhone.trim() || null,
        password: newPassword,
        role: newRole,
      },
      `Created user @${newUsername.trim()}.`,
    );
    if (!created) return;
    setNewUsername(''); setNewDisplayName(''); setNewEmail(''); setNewPhone(''); setNewPassword(''); setCreateOpen(false);
  }

  function openEditUser(user: AdminUser) {
    setEditUser(user);
    setEditUsername(user.username);
    setEditDisplayName(user.displayName);
    setEditEmail(user.email ?? '');
    setEditPhone(user.phone ?? '');
    setError('');
  }

  async function saveEditUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editUser || editBusy) return;
    setEditBusy(true);
    const ok = await mutate(
      `/api/admin/users/${editUser.id}`,
      'PATCH',
      {
        username: editUsername.trim(),
        displayName: editDisplayName.trim(),
        email: editEmail.trim(),
        phone: editPhone.trim() || null,
      },
      `Updated user @${editUsername.trim()}.`,
    );
    setEditBusy(false);
    if (ok) setEditUser(null);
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
    ? users.filter((user) =>
        `${user.displayName} ${user.username} ${user.email ?? ''} ${user.phone ?? ''} ${user.role}`
          .toLowerCase()
          .includes(normalizedQuery),
      )
    : users;

  return (
    <ModalFrame
      open
      role="dialog"
      labelledBy="users-title"
      onClose={onClose}
      initialFocusRef={addUserBtnRef}
      className="panel flex max-h-[min(85dvh,760px)] w-full max-w-4xl flex-col overflow-hidden shadow-2xl"
    >
        <header className="panel-heading flex h-12 shrink-0 items-center justify-between px-4">
          <h2 id="users-title" className="font-semibold">Users</h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              className={`secondary-button ${filterOpen ? 'bg-white/10' : ''}`}
              aria-expanded={filterOpen}
              aria-controls="users-filter-bar"
              onClick={toggleFilter}
            >
              <Search size={15} aria-hidden="true" /> <span className="hidden sm:inline">Filter</span>
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={() => setGeneratorTarget('standalone')}
            >
              <KeyRound size={15} aria-hidden="true" /> <span className="hidden sm:inline">Generate password</span>
            </button>
            <button ref={addUserBtnRef} type="button" className="secondary-button" onClick={() => setCreateOpen((open) => !open)}><Plus size={15} /> Add user</button>
            <IconButton label="Close users" onClick={onClose}><X size={16} /></IconButton>
          </div>
        </header>
        {filterOpen && (
          <div id="users-filter-bar" className="shrink-0 border-b border-white/10 px-3 py-2">
            <label className="search-box flex items-center gap-2 rounded-md px-2.5">
              <Search size={15} className="shrink-0 text-slate-400" aria-hidden="true" />
              <span className="sr-only">Filter users</span>
              <input
                ref={filterInputRef}
                type="search"
                value={filterQuery}
                onChange={(event) => setFilterQuery(event.target.value)}
                placeholder="Filter by name, @username, or role"
                className="h-9 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
              />
              {filterQuery && (
                <button type="button" aria-label="Clear user filter" onClick={() => setFilterQuery('')} className="rounded p-1 text-slate-400 hover:text-slate-100">
                  <X size={14} aria-hidden="true" />
                </button>
              )}
            </label>
          </div>
        )}
        {error && <p role="alert" className="mx-3 mt-3 rounded border border-rose-400/30 bg-rose-500/10 p-2 text-sm text-rose-100">{error}</p>}
        {status && <p role="status" className="mx-3 mt-3 rounded border border-emerald-400/30 bg-emerald-500/10 p-2 text-sm text-emerald-100">{status}</p>}
        {createOpen && (
          <form onSubmit={(event) => void addUser(event)} className="grid gap-2 border-b border-white/10 p-3 sm:grid-cols-2">
            <label className="text-xs text-slate-300">Username<input className="form-input mt-1" value={newUsername} onChange={(event) => setNewUsername(event.target.value)} autoComplete="off" required /></label>
            <label className="text-xs text-slate-300">Display name<input className="form-input mt-1" value={newDisplayName} onChange={(event) => setNewDisplayName(event.target.value)} required /></label>
            <label className="text-xs text-slate-300">Email<input className="form-input mt-1" type="email" maxLength={254} value={newEmail} onChange={(event) => setNewEmail(event.target.value)} placeholder="user@example.com" required /></label>
            <label className="text-xs text-slate-300">Phone (optional)<input className="form-input mt-1" type="tel" maxLength={40} value={newPhone} onChange={(event) => setNewPhone(event.target.value)} placeholder="+1 555-0100" /></label>
            <label className="text-xs text-slate-300">
              Initial password
              <span className="mt-1 flex gap-1.5">
                <input className="form-input min-w-0 flex-1" type="password" minLength={8} maxLength={256} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} autoComplete="new-password" required />
                <button type="button" className="secondary-button shrink-0 !px-2.5 text-xs" onClick={() => setGeneratorTarget('create')} title="Generate random password">
                  <KeyRound size={13} aria-hidden="true" /> Generate
                </button>
              </span>
            </label>
            <label className="text-xs text-slate-300">Role<select className="form-input mt-1" value={newRole} onChange={(event) => setNewRole(event.target.value as 'admin' | 'user')}><option value="user">User</option><option value="admin">Admin</option></select></label>
            <button type="submit" className="send-button h-10 rounded-lg text-sm font-semibold sm:col-span-2">Create user</button>
          </form>
        )}
        <div className="min-h-0 flex-1 overflow-auto p-3">
          <ul className="space-y-2">
            {visibleUsers.map((user) => {
              const isSelf = currentUserId !== null && user.id === currentUserId;
              const selfDeleteTipId = `self-delete-tip-${user.id}`;
              const selfDeleteMessage = "You can't delete the account you're currently signed in with.";
              return (
                <li key={user.id} className="rounded-lg border border-white/10 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{user.displayName} <span className="text-slate-400">@{user.username}</span>{isSelf && <span className="ml-1.5 rounded bg-sky-500/15 px-1.5 py-0.5 text-[11px] font-medium text-sky-200">You</span>}{user.isSystem === 1 && <span className="ml-1.5 rounded bg-violet-500/15 px-1.5 py-0.5 text-[11px] font-medium text-violet-200">System</span>}</p>
                      <p className="mt-1 text-xs text-slate-400">
                        {user.role} · {user.isActive ? 'Active' : 'Disabled'}
                        {user.email ? ` · ${user.email}` : ' · No email'}
                        {user.phone ? ` · ${user.phone}` : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1 sm:grid sm:grid-cols-[46px_62px_116px_96px_54px] sm:gap-2 sm:justify-items-center">
                      {isSelf ? (
                        <>
                          <span aria-hidden="true" className="hidden sm:block" />
                          <button type="button" aria-disabled="true" title="Only another administrator can disable this account." className="text-button cursor-not-allowed text-slate-400/50 hover:text-slate-400/50 hover:no-underline" onClick={(event) => event.preventDefault()}>
                            {user.isActive ? 'Disable' : 'Enable'}
                          </button>
                          <button type="button" aria-disabled="true" title="Use Change password in your account menu to change your own password." className="text-button cursor-not-allowed text-slate-400/50 hover:text-slate-400/50 hover:no-underline" onClick={(event) => event.preventDefault()}>
                            Reset password
                          </button>
                          <button type="button" aria-disabled="true" title="Only another administrator can change this account's role." className="text-button cursor-not-allowed text-slate-400/50 hover:text-slate-400/50 hover:no-underline" onClick={(event) => event.preventDefault()}>
                            {user.role === 'admin' ? 'Make user' : 'Make admin'}
                          </button>
                          <button type="button" aria-disabled="true" aria-describedby={selfDeleteTipId} title={selfDeleteMessage} className="text-button has-tip cursor-not-allowed text-rose-200/45 hover:text-rose-200/45 hover:no-underline" onClick={(event) => event.preventDefault()}>
                            Delete
                            <span id={selfDeleteTipId} role="tooltip" className="tip tip-right tip-wrap">{selfDeleteMessage}</span>
                          </button>
                        </>
                      ) : (
                        <>
                          <button type="button" className="text-button" onClick={() => openEditUser(user)}>Edit</button>
                          <button type="button" className="text-button" onClick={() => void mutate(`/api/admin/users/${user.id}`, 'PATCH', { isActive: !user.isActive })}>{user.isActive ? 'Disable' : 'Enable'}</button>
                          <button type="button" className="text-button" onClick={() => setResetUserId((current) => current === user.id ? null : user.id)}>Reset password</button>
                          <button type="button" className="text-button" onClick={() => void mutate(`/api/admin/users/${user.id}`, 'PATCH', { role: user.role === 'admin' ? 'user' : 'admin' })}>{user.role === 'admin' ? 'Make user' : 'Make admin'}</button>
                          <button type="button" className="text-button text-rose-200" onClick={() => setPendingDeleteUser(user)}>Delete</button>
                        </>
                      )}
                    </div>
                  </div>
                  {!isSelf && editUser?.id === user.id && (
                    <form className="mt-3 grid gap-2 rounded-lg border border-white/10 bg-[var(--surface-inset)] p-3 sm:grid-cols-2" onSubmit={(event) => void saveEditUser(event)}>
                      <label className="text-xs text-slate-300">Username<input className="form-input mt-1" value={editUsername} onChange={(e) => setEditUsername(e.target.value)} required /></label>
                      <label className="text-xs text-slate-300">Display name<input className="form-input mt-1" value={editDisplayName} onChange={(e) => setEditDisplayName(e.target.value)} required /></label>
                      <label className="text-xs text-slate-300">Email<input className="form-input mt-1" type="email" maxLength={254} value={editEmail} onChange={(e) => setEditEmail(e.target.value)} required /></label>
                      <label className="text-xs text-slate-300">Phone (optional)<input className="form-input mt-1" type="tel" maxLength={40} value={editPhone} onChange={(e) => setEditPhone(e.target.value)} /></label>
                      <div className="flex justify-end gap-2 sm:col-span-2">
                        <button type="button" className="secondary-button !min-h-[32px] text-xs" onClick={() => setEditUser(null)}>Cancel</button>
                        <button type="submit" disabled={editBusy} className="send-button inline-flex min-h-[32px] items-center rounded-lg px-3 text-xs font-semibold text-white">Save changes</button>
                      </div>
                    </form>
                  )}
                  {!isSelf && resetUserId === user.id && (
                    <form className="mt-3 flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); void mutate(`/api/admin/users/${user.id}/password`, 'POST', { password: resetPassword }, `Password reset for @${user.username}. Active sessions were revoked.`).then((ok) => { if (ok) { setResetUserId(null); setResetPassword(''); } }); }}>
                      <label className="sr-only" htmlFor={`reset-password-${user.id}`}>New password for {user.username}</label>
                      <input id={`reset-password-${user.id}`} className="form-input min-w-0 flex-1" type="password" autoComplete="new-password" minLength={8} maxLength={256} value={resetPassword} onChange={(event) => setResetPassword(event.target.value)} placeholder="New password" required />
                      <button type="button" className="secondary-button !px-2.5 text-xs" onClick={() => setGeneratorTarget('reset')} title="Generate random password">
                        <KeyRound size={13} aria-hidden="true" /> Generate
                      </button>
                      <button type="submit" className="secondary-button">Reset</button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
          {visibleUsers.length === 0 && users.length > 0 && (
            <p className="py-6 text-center text-xs text-slate-400">No users match &ldquo;{filterQuery.trim()}&rdquo;.</p>
          )}
        </div>
      <ConfirmModal
        open={pendingDeleteUser !== null}
        title="Delete user?"
        description={pendingDeleteUser ? `Delete ${pendingDeleteUser.username} and their saved data? This cannot be undone.` : ''}
        confirmLabel="Delete user"
        tone="danger"
        busy={deleteBusy}
        onCancel={() => { if (!deleteBusy) setPendingDeleteUser(null); }}
        onConfirm={() => {
          if (!pendingDeleteUser || deleteBusy) return;
          const targetId = pendingDeleteUser.id;
          setDeleteBusy(true);
          void mutate(`/api/admin/users/${targetId}`, 'DELETE').finally(() => {
            setDeleteBusy(false);
            setPendingDeleteUser(null);
          });
        }}
      />
      {generatorTarget !== null && (
        <PasswordGeneratorModal
          onUsePassword={
            generatorTarget === 'create'
              ? (pwd) => setNewPassword(pwd)
              : generatorTarget === 'reset'
                ? (pwd) => setResetPassword(pwd)
                : undefined
          }
          onClose={() => setGeneratorTarget(null)}
        />
      )}
    </ModalFrame>
  );
}
