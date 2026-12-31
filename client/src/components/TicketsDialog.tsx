import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { KeyRound, MessageSquare, Plus, RefreshCw, Send, Trash2, UserCheck, X } from 'lucide-react';
import { ConfirmModal, ModalFrame } from './Modal';
import { PasswordGeneratorModal } from './PasswordGeneratorModal';
import { TicketCreateForm } from './tickets/TicketCreateForm';
import { TicketListPane } from './tickets/TicketListPane';
import {
  CLOSED_STATUSES,
  MAX_MESSAGE_LEN,
  MAX_STATUS_MESSAGE_LEN,
  STATUS_META,
  SYSTEM_TYPE_META,
  formatTicketDateTime as formatDateTime,
  type TicketMessage,
  type TicketStatus,
  type TicketSummary,
} from './tickets/ticketMeta';

const UI_HEADERS = { 'X-Apiman-Client': 'local-ui' } as const;

export function TicketsDialog({
  isAdmin,
  onClose,
  onUnreadChanged,
}: {
  isAdmin: boolean;
  onClose: () => void;
  onUnreadChanged: () => void;
}) {
  const titleId = useId();
  const newTitleInputRef = useRef<HTMLInputElement>(null);

  const [tickets, setTickets] = useState<TicketSummary[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [maxOpenPerUser, setMaxOpenPerUser] = useState(5);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [mode, setMode] = useState<'create' | 'detail'>('create');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedTicket, setSelectedTicket] = useState<TicketSummary | null>(null);
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);

  const [newTitle, setNewTitle] = useState('');
  const [newMessage, setNewMessage] = useState('');
  const [replyMessage, setReplyMessage] = useState('');
  const [adminStatus, setAdminStatus] = useState<Exclude<TicketStatus, 'deleted'>>('resolved');
  const [adminStatusMessage, setAdminStatusMessage] = useState('');
  const [actionPassword, setActionPassword] = useState('');
  const [actionRole, setActionRole] = useState<'user' | 'admin'>('user');
  const [generatorOpen, setGeneratorOpen] = useState(false);
  const [actionSuccess, setActionSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const loadList = useCallback(async (filter: string) => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (filter) params.set('status', filter);
      const res = await fetch(`/api/tickets${params.toString() ? `?${params.toString()}` : ''}`, {
        cache: 'no-store',
        headers: UI_HEADERS,
      });
      const payload = (await res.json().catch(() => ({}))) as {
        items?: TicketSummary[];
        maxOpenPerUser?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(payload.error ?? 'Could not load tickets.');
      setTickets(payload.items ?? []);
      if (typeof payload.maxOpenPerUser === 'number') setMaxOpenPerUser(payload.maxOpenPerUser);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load tickets.');
    } finally {
      setLoading(false);
    }
  }, []);

  const openTicket = useCallback(
    async (id: string, preserveStatus = false) => {
      setMode('detail');
      setSelectedId(id);
      setDetailLoading(true);
      setError('');
      if (!preserveStatus) setActionSuccess('');
      setActionPassword('');
      setActionRole('user');
      setReplyMessage('');
      try {
        const res = await fetch(`/api/tickets/${encodeURIComponent(id)}`, {
          cache: 'no-store',
          headers: UI_HEADERS,
        });
        const payload = (await res.json().catch(() => ({}))) as {
          ticket?: TicketSummary;
          messages?: TicketMessage[];
          error?: string;
        };
        if (!res.ok || !payload.ticket) throw new Error(payload.error ?? 'Could not load ticket.');
        setSelectedTicket(payload.ticket);
        setMessages(payload.messages ?? []);
        if (payload.ticket.status !== 'deleted') {
          setAdminStatus(payload.ticket.status);
          setAdminStatusMessage(payload.ticket.statusMessage ?? '');
        }
        setTickets((current) => current.map((t) => (t.id === id ? { ...t, unread: false } : t)));
        onUnreadChanged();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Could not load ticket.');
      } finally {
        setDetailLoading(false);
      }
    },
    [onUnreadChanged],
  );

  useEffect(() => {
    void loadList(statusFilter);
  }, [loadList, statusFilter]);

  async function createTicket() {
    const title = newTitle.trim();
    const message = newMessage.trim();
    if (!title || !message || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...UI_HEADERS },
        body: JSON.stringify({ title, message }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ticket?: TicketSummary;
        message?: TicketMessage;
        error?: string;
      };
      if (!res.ok || !payload.ticket) throw new Error(payload.error ?? 'Could not create ticket.');
      setNewTitle('');
      setNewMessage('');
      await loadList(statusFilter);
      setMode('detail');
      setSelectedId(payload.ticket.id);
      setSelectedTicket(payload.ticket);
      setMessages(payload.message ? [payload.message] : []);
      setAdminStatus('open');
      setAdminStatusMessage('');
      onUnreadChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create ticket.');
    } finally {
      setBusy(false);
    }
  }

  async function sendReply() {
    if (!selectedTicket || !replyMessage.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/tickets/${encodeURIComponent(selectedTicket.id)}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...UI_HEADERS },
        body: JSON.stringify({ message: replyMessage.trim() }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        message?: TicketMessage;
        messageCount?: number;
        status?: TicketStatus;
        statusMessage?: string | null;
        error?: string;
      };
      if (!res.ok || !payload.message) throw new Error(payload.error ?? 'Could not send reply.');
      setReplyMessage('');
      await openTicket(selectedTicket.id);
      await loadList(statusFilter);
      onUnreadChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not send reply.');
    } finally {
      setBusy(false);
    }
  }

  async function updateStatus() {
    if (!selectedTicket || selectedTicket.status === 'deleted' || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/tickets/${encodeURIComponent(selectedTicket.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...UI_HEADERS },
        body: JSON.stringify({ status: adminStatus, statusMessage: adminStatusMessage.trim() || null }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(payload.error ?? 'Could not update ticket status.');
      await openTicket(selectedTicket.id);
      await loadList(statusFilter);
      onUnreadChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update ticket status.');
    } finally {
      setBusy(false);
    }
  }

  async function softDeleteTicket() {
    if (!selectedTicket || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/tickets/${encodeURIComponent(selectedTicket.id)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', ...UI_HEADERS },
        body: JSON.stringify({ statusMessage: adminStatusMessage.trim() || 'Deleted by administrator.' }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(payload.error ?? 'Could not delete ticket.');
      setDeleteOpen(false);
      await openTicket(selectedTicket.id);
      await loadList(statusFilter);
      onUnreadChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not delete ticket.');
    } finally {
      setBusy(false);
    }
  }

  async function approveRegistration() {
    if (!selectedTicket || !actionPassword || busy) return;
    setBusy(true);
    setError('');
    setActionSuccess('');
    try {
      const res = await fetch(`/api/tickets/${encodeURIComponent(selectedTicket.id)}/approve-registration`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...UI_HEADERS },
        body: JSON.stringify({ password: actionPassword, role: actionRole }),
      });
      const payload = (await res.json().catch(() => ({}))) as { username?: string; error?: string };
      if (!res.ok) throw new Error(payload.error ?? 'Could not approve registration.');
      setActionPassword('');
      setActionSuccess(`User ${payload.username ?? ''} created and ticket resolved.`);
      await openTicket(selectedTicket.id, true);
      await loadList(statusFilter);
      onUnreadChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not approve registration.');
    } finally {
      setBusy(false);
    }
  }

  async function fulfillPasswordReset() {
    if (!selectedTicket || !actionPassword || busy) return;
    setBusy(true);
    setError('');
    setActionSuccess('');
    try {
      const res = await fetch(`/api/tickets/${encodeURIComponent(selectedTicket.id)}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...UI_HEADERS },
        body: JSON.stringify({ password: actionPassword }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(payload.error ?? 'Could not reset password.');
      setActionPassword('');
      setActionSuccess('Password reset completed and active sessions revoked.');
      await openTicket(selectedTicket.id, true);
      await loadList(statusFilter);
      onUnreadChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not reset password.');
    } finally {
      setBusy(false);
    }
  }

  const isClosed = selectedTicket ? CLOSED_STATUSES.has(selectedTicket.status) : false;
  const isDeleted = selectedTicket?.status === 'deleted';
  const atLimit = selectedTicket ? selectedTicket.messageCount >= selectedTicket.maxMessages : false;
  const canReply = Boolean(selectedTicket) && !isClosed && !isDeleted && !atLimit && !busy;

  return (
    <>
      <ModalFrame
        open
        role="dialog"
        labelledBy={titleId}
        onClose={onClose}
        initialFocusRef={newTitleInputRef}
        className="panel flex h-[min(86dvh,760px)] w-full max-w-5xl flex-col overflow-hidden shadow-2xl"
      >
        <header className="panel-heading flex h-12 shrink-0 items-center justify-between gap-2 px-4">
          <h2 id={titleId} className="inline-flex items-center gap-2 font-semibold text-slate-100">
            <MessageSquare size={16} aria-hidden="true" className="text-sky-300" />
            Support Tickets
          </h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="secondary-button !min-h-[32px] !px-2.5 text-xs"
              disabled={loading}
              onClick={() => void loadList(statusFilter)}
            >
              <RefreshCw size={13} aria-hidden="true" className={loading ? 'animate-spin' : ''} />
              Refresh
            </button>
            <button
              type="button"
              className="send-button inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-white"
              onClick={() => { setMode('create'); setSelectedId(null); setSelectedTicket(null); setError(''); }}
            >
              <Plus size={14} aria-hidden="true" /> New Ticket
            </button>
            <button type="button" aria-label="Close support tickets" onClick={onClose} className="icon-button">
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </header>

        {error && (
          <p role="alert" className="mx-4 mt-2.5 shrink-0 rounded border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
            {error}
          </p>
        )}

        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden md:grid-cols-[minmax(0,38%)_minmax(0,62%)]">
          <TicketListPane
            isAdmin={isAdmin}
            tickets={tickets}
            statusFilter={statusFilter}
            loading={loading}
            selectedId={selectedId}
            mode={mode}
            onStatusFilterChange={setStatusFilter}
            onSelectTicket={(id) => void openTicket(id)}
          />

          {/* Right: create form or conversation thread */}
          <section className="flex min-h-0 flex-1 flex-col overflow-hidden p-4">
            {mode === 'create' || !selectedTicket ? (
              <TicketCreateForm
                isAdmin={isAdmin}
                maxOpenPerUser={maxOpenPerUser}
                titleInputRef={newTitleInputRef}
                title={newTitle}
                message={newMessage}
                busy={busy}
                onTitleChange={setNewTitle}
                onMessageChange={setNewMessage}
                onSubmit={() => void createTicket()}
              />
            ) : detailLoading ? (
              <div className="grid flex-1 place-items-center text-xs text-slate-400">Loading conversation…</div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
                <div className="shrink-0 space-y-2 border-b border-white/[0.08] pb-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="break-words text-sm font-semibold text-slate-100">{selectedTicket.title}</h3>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {isAdmin && `By ${selectedTicket.ownerDisplayName ?? selectedTicket.ownerUsername ?? 'System'} · `}
                        {selectedTicket.messageCount} / {selectedTicket.maxMessages} messages · Updated {formatDateTime(selectedTicket.updatedAt)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {isAdmin && selectedTicket.ticketType && selectedTicket.ticketType !== 'support' && (
                        <span className={`rounded px-2 py-0.5 text-[10px] font-semibold ring-1 ${SYSTEM_TYPE_META[selectedTicket.ticketType].className}`}>
                          {SYSTEM_TYPE_META[selectedTicket.ticketType].label}
                        </span>
                      )}
                      <span className={`rounded px-2 py-0.5 text-[11px] font-medium ring-1 ${STATUS_META[selectedTicket.status].className}`}>
                        {STATUS_META[selectedTicket.status].label}
                      </span>
                    </div>
                  </div>

                  {isAdmin && selectedTicket.ticketType && selectedTicket.ticketType !== 'support' && selectedTicket.metadata && (
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-lg border border-white/10 bg-[var(--surface-inset)] px-3 py-2 text-[11px] text-slate-300">
                      <span><strong className="text-slate-400">Username:</strong> {selectedTicket.metadata.username ?? '—'}</span>
                      {selectedTicket.metadata.displayName && (
                        <span><strong className="text-slate-400">Display name:</strong> {selectedTicket.metadata.displayName}</span>
                      )}
                      <span><strong className="text-slate-400">Email:</strong> {selectedTicket.metadata.email ?? '—'}</span>
                      {selectedTicket.ticketType === 'registration' && (
                        <span><strong className="text-slate-400">Phone:</strong> {selectedTicket.metadata.phone || 'Not provided'}</span>
                      )}
                    </div>
                  )}

                  {actionSuccess && (
                    <p role="status" className="rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100">
                      {actionSuccess}
                    </p>
                  )}

                  {selectedTicket.statusMessage && (
                    <div
                      role="note"
                      className={`rounded-lg border px-3 py-2 text-xs ${
                        isDeleted
                          ? 'border-rose-400/35 bg-rose-500/10 text-rose-100'
                          : 'border-amber-400/30 bg-amber-500/10 text-amber-100'
                      }`}
                    >
                      <p className="font-medium">{selectedTicket.statusMessage}</p>
                      {(selectedTicket.deletedByDisplayName || selectedTicket.closedByDisplayName) && (
                        <p className="mt-0.5 text-[11px] opacity-80">
                          {isDeleted
                            ? `Deleted by ${selectedTicket.deletedByDisplayName ?? 'Administrator'} · ${formatDateTime(selectedTicket.deletedAt)}`
                            : `Updated by ${selectedTicket.closedByDisplayName ?? 'Administrator'} · ${formatDateTime(selectedTicket.closedAt ?? selectedTicket.updatedAt)}`}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Message thread */}
                <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1">
                  {messages.map((msg) => {
                    const isAdminMsg = msg.authorRole === 'admin';
                    const isSystemMsg = msg.authorRole === 'system';
                    return (
                      <article
                        key={msg.id}
                        className={`rounded-lg border p-3 text-xs ${
                          isSystemMsg
                            ? 'border-violet-400/30 bg-violet-500/10'
                            : isAdminMsg
                              ? 'border-sky-400/25 bg-sky-500/10'
                              : 'border-white/10 bg-[var(--surface-inset)]'
                        }`}
                      >
                        <header className="mb-1 flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-100">
                            {msg.authorDisplayName}
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                isSystemMsg
                                  ? 'bg-violet-500/20 text-violet-200'
                                  : isAdminMsg
                                    ? 'bg-sky-500/20 text-sky-200'
                                    : 'bg-slate-600/40 text-slate-300'
                              }`}
                            >
                              {isSystemMsg ? 'System' : isAdminMsg ? 'Admin' : 'User'}
                            </span>
                          </span>
                          <span className="text-[11px] text-slate-400">{formatDateTime(msg.createdAt)}</span>
                        </header>
                        <p className="whitespace-pre-wrap break-words text-slate-200">{msg.body}</p>
                      </article>
                    );
                  })}
                </div>

                {/* Admin system-ticket action panel */}
                {isAdmin && !isClosed && !isDeleted && selectedTicket.ticketType === 'registration' && (
                  <div className="shrink-0 space-y-2 rounded-lg border border-violet-400/30 bg-violet-500/10 p-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label="New user role"
                        value={actionRole}
                        onChange={(e) => setActionRole(e.target.value as 'user' | 'admin')}
                        className="form-input !h-8 w-auto !py-0 text-xs"
                      >
                        <option value="user">User</option>
                        <option value="admin">Admin</option>
                      </select>
                      <input
                        type="password"
                        aria-label="Password for new user"
                        value={actionPassword}
                        onChange={(e) => setActionPassword(e.target.value)}
                        placeholder="Assign password (min 8 chars)"
                        className="form-input !h-8 min-w-[160px] flex-1 px-2.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setGeneratorOpen(true)}
                        className="secondary-button !min-h-[32px] !px-2.5 text-xs"
                      >
                        <KeyRound size={13} aria-hidden="true" /> Generate password
                      </button>
                      <button
                        type="button"
                        disabled={busy || actionPassword.length < 8}
                        onClick={() => void approveRegistration()}
                        className="send-button inline-flex min-h-[32px] items-center gap-1 rounded-lg px-3 text-xs font-semibold text-white disabled:opacity-45"
                      >
                        <UserCheck size={13} aria-hidden="true" /> Approve &amp; Create User
                      </button>
                    </div>
                  </div>
                )}

                {isAdmin && !isClosed && !isDeleted && selectedTicket.ticketType === 'password_reset' && (
                  <div className="shrink-0 space-y-2 rounded-lg border border-amber-400/30 bg-amber-500/10 p-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="password"
                        aria-label="New password for user"
                        value={actionPassword}
                        onChange={(e) => setActionPassword(e.target.value)}
                        placeholder="New password (min 8 chars)"
                        className="form-input !h-8 min-w-[160px] flex-1 px-2.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setGeneratorOpen(true)}
                        className="secondary-button !min-h-[32px] !px-2.5 text-xs"
                      >
                        <KeyRound size={13} aria-hidden="true" /> Generate password
                      </button>
                      <button
                        type="button"
                        disabled={busy || actionPassword.length < 8}
                        onClick={() => void fulfillPasswordReset()}
                        className="send-button inline-flex min-h-[32px] items-center gap-1 rounded-lg px-3 text-xs font-semibold text-white disabled:opacity-45"
                      >
                        <KeyRound size={13} aria-hidden="true" /> Reset Password
                      </button>
                    </div>
                  </div>
                )}

                {/* Admin controls */}
                {isAdmin && !isDeleted && (
                  <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-white/[0.08] pt-2.5 text-xs">
                    <select
                      aria-label="Ticket status"
                      value={adminStatus}
                      onChange={(e) => setAdminStatus(e.target.value as Exclude<TicketStatus, 'deleted'>)}
                      className="form-input !h-8 w-auto !py-0 text-xs"
                    >
                      <option value="open">Open</option>
                      <option value="answered">Answered</option>
                      <option value="resolved">Resolved</option>
                      <option value="closed_unsolved">Closed (Unsolved)</option>
                      <option value="closed">Closed</option>
                    </select>
                    <input
                      type="text"
                      aria-label="Status message"
                      maxLength={MAX_STATUS_MESSAGE_LEN}
                      value={adminStatusMessage}
                      onChange={(e) => setAdminStatusMessage(e.target.value)}
                      placeholder="Optional status message…"
                      className="form-input !h-8 min-w-[140px] flex-1 px-2.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void updateStatus()}
                      className="secondary-button !min-h-[32px] !px-2.5 text-xs"
                    >
                      Update Status
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setDeleteOpen(true)}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-rose-400/35 bg-rose-500/15 px-2.5 text-xs font-medium text-rose-100 hover:bg-rose-500/25"
                    >
                      <Trash2 size={13} aria-hidden="true" /> Delete
                    </button>
                  </div>
                )}

                {/* Reply composer */}
                {isDeleted ? (
                  <p className="shrink-0 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
                    This ticket is deleted and read-only. It is hidden from the user.
                  </p>
                ) : isClosed || atLimit ? (
                  <p className="shrink-0 rounded-lg border border-white/10 bg-[var(--surface-inset)] px-3 py-2 text-xs text-slate-300">
                    {atLimit
                      ? 'Maximum of 10 messages reached. This ticket is closed as unsolved.'
                      : 'This ticket is closed and cannot accept new messages.'}
                  </p>
                ) : (
                  <div className="shrink-0 space-y-1.5 border-t border-white/[0.08] pt-2.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>Reply (text only)</span>
                      <span>
                        {replyMessage.length} / {MAX_MESSAGE_LEN}
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <textarea
                        aria-label="Reply message"
                        maxLength={MAX_MESSAGE_LEN}
                        value={replyMessage}
                        onChange={(e) => setReplyMessage(e.target.value)}
                        placeholder="Write a reply…"
                        rows={2}
                        className="form-input min-h-[54px] flex-1 resize-y p-2.5 text-xs"
                      />
                      <button
                        type="button"
                        disabled={!canReply || !replyMessage.trim()}
                        onClick={() => void sendReply()}
                        className="send-button inline-flex min-h-[36px] shrink-0 items-center gap-1.5 self-end rounded-lg px-3.5 text-xs font-semibold text-white disabled:opacity-45"
                      >
                        <Send size={13} aria-hidden="true" /> Send
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </ModalFrame>

      <ConfirmModal
        open={deleteOpen}
        title="Soft delete this ticket?"
        description="This ticket will disappear completely for the user. Administrators will still see it in a blocked, read-only Deleted state."
        confirmLabel="Delete ticket"
        tone="danger"
        busy={busy}
        onCancel={() => { if (!busy) setDeleteOpen(false); }}
        onConfirm={() => void softDeleteTicket()}
      />

      {generatorOpen && (
        <PasswordGeneratorModal
          onUsePassword={(generated) => {
            setActionPassword(generated);
            setGeneratorOpen(false);
          }}
          onClose={() => setGeneratorOpen(false)}
        />
      )}
    </>
  );
}
