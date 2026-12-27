import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { MessageSquare, Plus, RefreshCw, Send, Trash2, X } from 'lucide-react';
import { ConfirmModal, ModalFrame } from './Modal';

type TicketStatus = 'open' | 'answered' | 'resolved' | 'closed_unsolved' | 'closed' | 'deleted';

interface TicketSummary {
  id: string;
  ownerUserId: string;
  ownerUsername: string | null;
  ownerDisplayName: string | null;
  title: string;
  status: TicketStatus;
  statusMessage: string | null;
  messageCount: number;
  maxMessages: number;
  lastActorRole: 'user' | 'admin';
  closedAt: string | null;
  closedByDisplayName: string | null;
  deletedAt: string | null;
  deletedByDisplayName: string | null;
  createdAt: string;
  updatedAt: string;
  unread: boolean;
}

interface TicketMessage {
  id: string;
  ticketId: string;
  authorUserId: string | null;
  authorRole: 'admin' | 'user';
  authorDisplayName: string;
  body: string;
  createdAt: string;
}

const UI_HEADERS = { 'X-Apiman-Client': 'local-ui' } as const;
const MAX_TITLE_LEN = 120;
const MAX_MESSAGE_LEN = 4000;
const MAX_STATUS_MESSAGE_LEN = 500;
const CLOSED_STATUSES = new Set<TicketStatus>(['resolved', 'closed_unsolved', 'closed', 'deleted']);

const STATUS_META: Record<TicketStatus, { label: string; className: string }> = {
  open: { label: 'Open', className: 'bg-sky-500/15 text-sky-200 ring-sky-400/30' },
  answered: { label: 'Answered', className: 'bg-emerald-500/15 text-emerald-200 ring-emerald-400/30' },
  resolved: { label: 'Resolved', className: 'bg-teal-500/15 text-teal-200 ring-teal-400/30' },
  closed_unsolved: { label: 'Closed (Unsolved)', className: 'bg-amber-500/15 text-amber-200 ring-amber-400/30' },
  closed: { label: 'Closed', className: 'bg-slate-500/15 text-slate-300 ring-slate-400/30' },
  deleted: { label: 'Deleted', className: 'bg-rose-500/15 text-rose-200 ring-rose-400/35' },
};

function formatDateTime(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}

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
    async (id: string) => {
      setMode('detail');
      setSelectedId(id);
      setDetailLoading(true);
      setError('');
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
          {/* Left: ticket list */}
          <aside aria-label="Ticket list" className="flex min-h-0 flex-col border-b border-white/[0.08] md:border-b-0 md:border-r">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] px-3 py-2">
              <label className="flex items-center gap-1.5 text-xs text-slate-300">
                <span className="sr-only">Filter by status</span>
                <select
                  aria-label="Filter tickets by status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="form-input !h-8 w-auto min-w-[140px] !py-0 text-xs"
                >
                  <option value="">All statuses</option>
                  <option value="open">Open</option>
                  <option value="answered">Answered</option>
                  <option value="resolved">Resolved</option>
                  <option value="closed_unsolved">Closed (Unsolved)</option>
                  <option value="closed">Closed</option>
                  {isAdmin && <option value="deleted">Deleted</option>}
                </select>
              </label>
              <span className="text-[11px] text-slate-400">
                {tickets.length} {tickets.length === 1 ? 'ticket' : 'tickets'}
              </span>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-2">
              {loading && tickets.length === 0 ? (
                <div className="grid min-h-[120px] place-items-center text-xs text-slate-400">Loading tickets…</div>
              ) : tickets.length === 0 ? (
                <div className="grid min-h-[120px] place-items-center px-3 text-center text-xs text-slate-400">
                  No tickets yet. Use New Ticket to message an administrator.
                </div>
              ) : (
                <ul className="space-y-1.5">
                  {tickets.map((ticket) => {
                    const meta = STATUS_META[ticket.status];
                    const active = mode === 'detail' && selectedId === ticket.id;
                    return (
                      <li key={ticket.id}>
                        <button
                          type="button"
                          onClick={() => void openTicket(ticket.id)}
                          className={`w-full rounded-lg border p-2.5 text-left transition ${
                            active
                              ? 'border-sky-400/50 bg-sky-500/10'
                              : 'border-white/[0.08] bg-[var(--surface-inset)] hover:bg-white/[0.04]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="min-w-0 truncate text-xs font-semibold text-slate-100">
                              {ticket.unread && (
                                <span
                                  aria-label="Unread update"
                                  className="mr-1.5 inline-block h-2 w-2 rounded-full bg-rose-400 align-middle"
                                />
                              )}
                              {ticket.title}
                            </p>
                            <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ring-1 ${meta.className}`}>
                              {meta.label}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-400">
                            <span className="truncate">
                              {isAdmin ? `${ticket.ownerDisplayName ?? ticket.ownerUsername ?? 'User'} · ` : ''}
                              {ticket.messageCount}/{ticket.maxMessages} msgs
                            </span>
                            <span className="shrink-0">{formatDateTime(ticket.updatedAt)}</span>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </aside>

          {/* Right: create form or conversation thread */}
          <section className="flex min-h-0 flex-1 flex-col overflow-hidden p-4">
            {mode === 'create' || !selectedTicket ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void createTicket();
                }}
                className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto"
              >
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">Create a Support Ticket</h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Text only — images and file attachments are not supported. Max {MAX_MESSAGE_LEN} characters and 10 messages per ticket.
                    {!isAdmin && ` Open ticket limit: ${maxOpenPerUser}.`}
                  </p>
                </div>

                <label className="space-y-1 text-xs text-slate-300">
                  <span>Title</span>
                  <input
                    ref={newTitleInputRef}
                    type="text"
                    required
                    maxLength={MAX_TITLE_LEN}
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Short summary of your issue or request"
                    className="form-input h-9 w-full px-3 text-xs"
                  />
                </label>

                <label className="flex min-h-0 flex-1 flex-col space-y-1 text-xs text-slate-300">
                  <div className="flex items-center justify-between">
                    <span>Message</span>
                    <span className="text-[11px] text-slate-400">
                      {newMessage.length} / {MAX_MESSAGE_LEN}
                    </span>
                  </div>
                  <textarea
                    required
                    maxLength={MAX_MESSAGE_LEN}
                    value={newMessage}
                    onChange={(e) => setNewMessage(e.target.value)}
                    placeholder="Describe your issue or request in detail…"
                    className="form-input min-h-[140px] w-full flex-1 resize-y p-3 text-xs"
                  />
                </label>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={busy || !newTitle.trim() || !newMessage.trim()}
                    className="send-button inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-4 text-xs font-semibold text-white disabled:opacity-45"
                  >
                    <Send size={13} aria-hidden="true" /> Submit Ticket
                  </button>
                </div>
              </form>
            ) : detailLoading ? (
              <div className="grid flex-1 place-items-center text-xs text-slate-400">Loading conversation…</div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
                <div className="shrink-0 space-y-2 border-b border-white/[0.08] pb-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="break-words text-sm font-semibold text-slate-100">{selectedTicket.title}</h3>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {isAdmin && `By ${selectedTicket.ownerDisplayName ?? selectedTicket.ownerUsername ?? 'User'} · `}
                        {selectedTicket.messageCount} / {selectedTicket.maxMessages} messages · Updated {formatDateTime(selectedTicket.updatedAt)}
                      </p>
                    </div>
                    <span className={`shrink-0 rounded px-2 py-0.5 text-[11px] font-medium ring-1 ${STATUS_META[selectedTicket.status].className}`}>
                      {STATUS_META[selectedTicket.status].label}
                    </span>
                  </div>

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
                    return (
                      <article
                        key={msg.id}
                        className={`rounded-lg border p-3 text-xs ${
                          isAdminMsg
                            ? 'border-sky-400/25 bg-sky-500/10'
                            : 'border-white/10 bg-[var(--surface-inset)]'
                        }`}
                      >
                        <header className="mb-1 flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-100">
                            {msg.authorDisplayName}
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                isAdminMsg ? 'bg-sky-500/20 text-sky-200' : 'bg-slate-600/40 text-slate-300'
                              }`}
                            >
                              {isAdminMsg ? 'Admin' : 'User'}
                            </span>
                          </span>
                          <span className="text-[11px] text-slate-400">{formatDateTime(msg.createdAt)}</span>
                        </header>
                        <p className="whitespace-pre-wrap break-words text-slate-200">{msg.body}</p>
                      </article>
                    );
                  })}
                </div>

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
    </>
  );
}
