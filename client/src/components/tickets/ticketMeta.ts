export type TicketStatus = 'open' | 'answered' | 'resolved' | 'closed_unsolved' | 'closed' | 'deleted';
export type TicketType = 'support' | 'registration' | 'password_reset';
export type TicketActorRole = 'user' | 'admin' | 'system';

export interface TicketMetadata {
  username?: string;
  displayName?: string;
  email?: string;
  phone?: string | null;
  userId?: string | null;
}

export interface TicketSummary {
  id: string;
  ownerUserId: string | null;
  ownerUsername: string | null;
  ownerDisplayName: string | null;
  ticketType?: TicketType;
  metadata?: TicketMetadata | null;
  title: string;
  status: TicketStatus;
  statusMessage: string | null;
  messageCount: number;
  maxMessages: number;
  lastActorRole: TicketActorRole;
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
  authorRole: TicketActorRole;
  authorDisplayName: string;
  body: string;
  createdAt: string;
}

export const SYSTEM_TYPE_META: Record<Exclude<TicketType, 'support'>, { label: string; className: string }> = {
  registration: { label: 'SYSTEM · Registration', className: 'bg-violet-500/15 text-violet-200 ring-violet-400/35' },
  password_reset: { label: 'SYSTEM · Password Reset', className: 'bg-amber-500/15 text-amber-200 ring-amber-400/35' },
};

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
