import { STATUS_META, SYSTEM_TYPE_META, formatTicketDateTime, type TicketSummary } from './ticketMeta';

export function TicketListPane({
  isAdmin,
  tickets,
  statusFilter,
  loading,
  selectedId,
  mode,
  onStatusFilterChange,
  onSelectTicket,
}: {
  isAdmin: boolean;
  tickets: TicketSummary[];
  statusFilter: string;
  loading: boolean;
  selectedId: string | null;
  mode: 'create' | 'detail';
  onStatusFilterChange: (next: string) => void;
  onSelectTicket: (id: string) => void;
}) {
  return (
    <aside aria-label="Ticket list" className="flex min-h-0 flex-col border-b border-white/[0.08] md:border-b-0 md:border-r">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] px-3 py-2">
        <label className="flex items-center gap-1.5 text-xs text-slate-300">
          <span className="sr-only">Filter by status</span>
          <select
            aria-label="Filter tickets by status"
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value)}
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
                    onClick={() => onSelectTicket(ticket.id)}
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
                        {isAdmin && ticket.ticketType && ticket.ticketType !== 'support' && (
                          <span className={`mr-1.5 inline-block rounded px-1 py-0.5 text-[9px] font-semibold ring-1 ${SYSTEM_TYPE_META[ticket.ticketType].className}`}>
                            {SYSTEM_TYPE_META[ticket.ticketType].label}
                          </span>
                        )}
                        {isAdmin ? `${ticket.ownerDisplayName ?? ticket.ownerUsername ?? 'System'} · ` : ''}
                        {ticket.messageCount}/{ticket.maxMessages} msgs
                      </span>
                      <span className="shrink-0">{formatTicketDateTime(ticket.updatedAt)}</span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
