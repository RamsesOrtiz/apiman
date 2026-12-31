import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { RefreshCw, ShieldCheck, X } from 'lucide-react';
import { ModalFrame } from './Modal';

interface AuditItem {
  id: number;
  action: string;
  actorUserId: string | null;
  actorUsername: string | null;
  targetUserId: string | null;
  targetUsername: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

interface AuditResponse {
  items: AuditItem[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

const AUDIT_ACTIONS = [
  'auth.login_failed',
  'user.created',
  'user.updated',
  'user.features_updated',
  'features.order_updated',
  'user.deleted',
  'user.password_reset',
  'user.password_changed',
  'history.exported',
  'collection.exported',
  'collection.imported',
  'environment.created',
  'environment.duplicated',
  'environment.deleted',
  'environment.variables_updated',
  'runner.executed',
  'loadtest.executed',
  'mock.created',
  'mock.updated',
  'mock.deleted',
  'ticket.created',
  'ticket.replied',
  'ticket.status_updated',
  'ticket.deleted',
  'snapshot.created',
  'snapshot.deleted',
  'monitor.created',
  'monitor.updated',
  'monitor.deleted',
  'soap.wsdl_checked',
  'soap.saved_created',
  'soap.saved_deleted',
  'soap.snapshot_created',
  'soap.snapshot_deleted',
  'doc.created',
  'doc.updated',
  'doc.deleted',
  'users.bootstrap_admin',
  'users.migrated_from_json',
] as const;

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}

function summarizeDetails(details: Record<string, unknown>): string {
  const keys = Object.keys(details);
  if (keys.length === 0) return '—';
  return JSON.stringify(details);
}

export function AuditLogDialog({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  const actionSelectRef = useRef<HTMLSelectElement>(null);
  const [items, setItems] = useState<AuditItem[]>([]);
  const [action, setAction] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const limit = 25;

  const load = useCallback(async (targetPage: number, targetAction: string) => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        limit: String(limit),
      });
      if (targetAction) params.set('action', targetAction);
      const result = await fetch(`/api/admin/audit?${params.toString()}`, {
        cache: 'no-store',
        headers: { 'X-Apiman-Client': 'local-ui' },
      });
      if (!result.ok) {
        let message = 'Could not load audit log.';
        try {
          const payload = (await result.json()) as { error?: string };
          if (payload.error) message = payload.error;
        } catch {
          /* Ignore non-JSON error bodies. */
        }
        throw new Error(message);
      }
      const data = (await result.json()) as AuditResponse;
      setItems(data.items);
      setPage(data.page);
      setTotal(data.total);
      setTotalPages(data.totalPages);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load audit log.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(page, action);
  }, [load, page, action]);

  return (
    <ModalFrame
      open
      role="dialog"
      labelledBy={titleId}
      onClose={onClose}
      initialFocusRef={actionSelectRef}
      className="panel flex max-h-[min(85dvh,760px)] w-full max-w-4xl flex-col overflow-hidden shadow-2xl"
    >
        <header className="panel-heading flex h-12 shrink-0 items-center justify-between gap-2 px-4">
          <h2 id={titleId} className="inline-flex items-center gap-2 font-semibold text-slate-100">
            <ShieldCheck size={16} aria-hidden="true" className="text-sky-300" />
            Audit log
          </h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              className="secondary-button !min-h-[32px] !px-2.5 text-xs"
              disabled={loading}
              onClick={() => void load(page, action)}
            >
              <RefreshCw size={14} aria-hidden="true" className={loading ? 'animate-spin' : ''} />
              Refresh
            </button>
            <button type="button" aria-label="Close audit log" onClick={onClose} className="icon-button">
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-4 py-2.5">
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <span>Action</span>
            <select
              ref={actionSelectRef}
              aria-label="Filter by action"
              value={action}
              onChange={(event) => { setAction(event.target.value); setPage(1); }}
              className="form-input !h-8 w-auto min-w-[190px] !py-0 text-xs"
            >
              <option value="">All events</option>
              {AUDIT_ACTIONS.map((name) => (
                <option key={name} value={name} className="bg-slate-900 text-slate-200">{name}</option>
              ))}
            </select>
          </label>
          <span className="text-xs text-slate-400">Read-only · {total} {total === 1 ? 'event' : 'events'}</span>
        </div>

        {error && (
          <p role="alert" className="mx-4 mt-3 rounded border border-rose-400/30 bg-rose-500/10 p-2 text-xs text-rose-100">
            {error}
          </p>
        )}

        <div className="min-h-0 flex-1 overflow-auto p-3">
          {loading && items.length === 0 ? (
            <div className="grid min-h-[160px] place-items-center text-sm text-slate-400">Loading audit events…</div>
          ) : items.length === 0 ? (
            <div className="grid min-h-[160px] place-items-center text-sm text-slate-400">No audit events match this filter.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400">
                    <th className="px-2.5 py-2 font-medium">Time</th>
                    <th className="px-2.5 py-2 font-medium">Action</th>
                    <th className="px-2.5 py-2 font-medium">Actor</th>
                    <th className="px-2.5 py-2 font-medium">Target</th>
                    <th className="px-2.5 py-2 font-medium">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {items.map((item) => (
                    <tr key={item.id} className="hover:bg-white/[0.02]">
                      <td className="whitespace-nowrap px-2.5 py-2 text-slate-300" title={item.createdAt}>
                        {formatTimestamp(item.createdAt)}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2">
                        <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[11px] text-sky-200 ring-1 ring-sky-400/25">
                          {item.action}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2 text-slate-200">
                        {item.actorUsername ?? (item.actorUserId ? item.actorUserId : <span className="text-slate-500">System</span>)}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2 text-slate-200">
                        {item.targetUsername ?? (item.targetUserId ? item.targetUserId : <span className="text-slate-500">—</span>)}
                      </td>
                      <td className="max-w-[260px] truncate px-2.5 py-2 font-mono text-[11px] text-slate-400" title={summarizeDetails(item.details)}>
                        {summarizeDetails(item.details)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] px-4 py-2.5 text-xs text-slate-400">
          <span>Page {page} of {totalPages} ({total} {total === 1 ? 'event' : 'events'})</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="secondary-button !min-h-[32px] !px-2.5 text-xs"
              disabled={loading || page <= 1}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              Previous
            </button>
            <button
              type="button"
              className="secondary-button !min-h-[32px] !px-2.5 text-xs"
              disabled={loading || page >= totalPages}
              onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
            >
              Next
            </button>
          </div>
        </footer>
    </ModalFrame>
  );
}
