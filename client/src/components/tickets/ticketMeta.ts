export type TicketStatus = 'open' | 'answered' | 'resolved' | 'closed_unsolved' | 'closed' | 'deleted';

export interface TicketSummary {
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

export interface TicketMessage {
  id: string;
  ticketId: string;
  authorUserId: string | null;
  authorRole: 'admin' | 'user';
  authorDisplayName: string;
  body: string;
  createdAt: string;
}

export const MAX_TITLE_LEN = 120;
export const MAX_MESSAGE_LEN = 4000;
export const MAX_STATUS_MESSAGE_LEN = 500;
export const CLOSED_STATUSES = new Set<TicketStatus>(['resolved', 'closed_unsolved', 'closed', 'deleted']);

export const STATUS_META: Record<TicketStatus, { label: string; className: string }> = {
  open: { label: 'Open', className: 'bg-sky-500/15 text-sky-200 ring-sky-400/30' },
  answered: { label: 'Answered', className: 'bg-emerald-500/15 text-emerald-200 ring-emerald-400/30' },
  resolved: { label: 'Resolved', className: 'bg-teal-500/15 text-teal-200 ring-teal-400/30' },
  closed_unsolved: { label: 'Closed (Unsolved)', className: 'bg-amber-500/15 text-amber-200 ring-amber-400/30' },
  closed: { label: 'Closed', className: 'bg-slate-500/15 text-slate-300 ring-slate-400/30' },
  deleted: { label: 'Deleted', className: 'bg-rose-500/15 text-rose-200 ring-rose-400/35' },
};

export function formatTicketDateTime(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}
