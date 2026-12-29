import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Camera, GitCompareArrows, Trash2, X } from 'lucide-react';
import type { ProxyResponse } from '../../types';
import { ConfirmModal, ModalFrame } from '../Modal';

export interface SoapSnapshotItem {
  id: string;
  requestId: string;
  label: string;
  statusCode: number;
  headers: Record<string, string>;
  body: string;
  bodyTruncated: boolean;
  createdAt: string;
}

const UI_HEADERS = { 'X-Apiman-Client': 'local-ui' } as const;

export function SoapSnapshotsModal({
  requestId,
  requestName,
  currentResponse,
  hasCompare,
  onDiffSnapshot,
  onClose,
}: {
  requestId: string;
  requestName: string;
  currentResponse: ProxyResponse | null;
  hasCompare: boolean;
  onDiffSnapshot: (baselineBody: string, currentBody: string) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const labelInputRef = useRef<HTMLInputElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const [items, setItems] = useState<SoapSnapshotItem[]>([]);
  const [maxSnapshots, setMaxSnapshots] = useState(10);
  const [label, setLabel] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [pendingDelete, setPendingDelete] = useState<SoapSnapshotItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/soap/saved/${encodeURIComponent(requestId)}/snapshots`, {
        cache: 'no-store',
        headers: UI_HEADERS,
      });
      const data = (await res.json().catch(() => ({}))) as {
        items?: SoapSnapshotItem[];
        maxSnapshots?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? 'Could not load SOAP snapshots.');
      setItems(data.items ?? []);
      setMaxSnapshots(data.maxSnapshots ?? 10);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load SOAP snapshots.');
    } finally {
      setLoading(false);
    }
  }, [requestId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveSnapshot() {
    if (!currentResponse || !label.trim() || saving) return;
    setSaving(true);
    setError('');
    setStatusMsg('');
    try {
      const res = await fetch(`/api/soap/saved/${encodeURIComponent(requestId)}/snapshots`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...UI_HEADERS },
        body: JSON.stringify({
          label: label.trim(),
          statusCode: currentResponse.status,
          headers: currentResponse.headers,
          body: currentResponse.body,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? 'Could not save SOAP snapshot.');
      setLabel('');
      setStatusMsg('Snapshot saved.');
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save SOAP snapshot.');
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!pendingDelete || deleteBusy) return;
    setDeleteBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/soap/snapshots/${encodeURIComponent(pendingDelete.id)}`, {
        method: 'DELETE',
        headers: UI_HEADERS,
      });
      if (!res.ok) throw new Error('Could not delete SOAP snapshot.');
      setPendingDelete(null);
      await load();
    } catch (cause) {
      setPendingDelete(null);
      setError(cause instanceof Error ? cause.message : 'Could not delete SOAP snapshot.');
    } finally {
      setDeleteBusy(false);
    }
  }

  const atLimit = items.length >= maxSnapshots;

  return (
    <>
      <ModalFrame
        open
        role="dialog"
        labelledBy={titleId}
        onClose={onClose}
        initialFocusRef={currentResponse ? labelInputRef : closeBtnRef}
        className="panel flex max-h-[min(84dvh,680px)] w-full max-w-2xl flex-col overflow-hidden shadow-2xl"
      >
        <header className="panel-heading flex h-12 shrink-0 items-center justify-between gap-2 px-4">
          <h2 id={titleId} className="inline-flex items-center gap-2 truncate font-semibold text-slate-100">
            <Camera size={16} aria-hidden="true" className="text-sky-300" />
            SOAP Snapshots — <span className="truncate font-normal text-slate-300">{requestName}</span>
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            aria-label="Close SOAP snapshots dialog"
            onClick={onClose}
            className="icon-button"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-xs">
          {currentResponse && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void saveSnapshot();
              }}
              className="flex flex-wrap items-center gap-2 rounded-lg border border-white/10 bg-[var(--surface-inset)] p-3"
            >
              <input
                ref={labelInputRef}
                type="text"
                maxLength={120}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Baseline label (e.g. v1.0 expected XML)"
                aria-label="SOAP snapshot label"
                className="form-input !h-8 min-w-[160px] flex-1 px-2.5 text-xs"
              />
              <button
                type="submit"
                disabled={saving || atLimit || !label.trim()}
                className="send-button inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-white disabled:!cursor-not-allowed disabled:opacity-45"
              >
                <Camera size={13} aria-hidden="true" /> Save Snapshot
              </button>
              <p className="w-full text-[11px] text-slate-400">
                Sensitive headers are redacted automatically. {items.length} / {maxSnapshots} saved.
              </p>
            </form>
          )}

          {error && <p role="alert" className="rounded border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-rose-100">{error}</p>}
          {statusMsg && <p role="status" className="rounded border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-emerald-100">{statusMsg}</p>}

          {loading ? (
            <p className="py-6 text-center text-slate-400">Loading snapshots…</p>
          ) : items.length === 0 ? (
            <p className="rounded-lg border border-dashed border-white/10 py-6 text-center text-slate-400">
              No baseline snapshots saved for this SOAP request yet.
            </p>
          ) : (
            <ul className="space-y-2">
              {items.map((snap) => (
                <li
                  key={snap.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-[var(--surface-inset)] p-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-slate-100">{snap.label}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      HTTP {snap.statusCode} · {new Date(snap.createdAt).toLocaleString()}
                      {snap.bodyTruncated && ' · truncated'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {currentResponse && (
                      <button
                        type="button"
                        disabled={!hasCompare}
                        title={hasCompare ? 'Diff against current response in Compare' : 'Compare feature is disabled for your account'}
                        onClick={() => onDiffSnapshot(snap.body, currentResponse.body)}
                        className="secondary-button !min-h-[30px] !px-2.5 text-xs disabled:!cursor-not-allowed disabled:opacity-45"
                      >
                        <GitCompareArrows size={13} aria-hidden="true" /> Diff vs Baseline
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPendingDelete(snap)}
                      aria-label={`Delete SOAP snapshot ${snap.label}`}
                      className="rounded p-1.5 text-slate-400 hover:bg-rose-400/10 hover:text-rose-200"
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </ModalFrame>

      <ConfirmModal
        open={pendingDelete !== null}
        title="Delete SOAP snapshot?"
        description={pendingDelete ? `Delete baseline snapshot "${pendingDelete.label}"?` : ''}
        confirmLabel="Delete snapshot"
        tone="danger"
        busy={deleteBusy}
        onCancel={() => { if (!deleteBusy) setPendingDelete(null); }}
        onConfirm={() => void confirmDelete()}
      />
    </>
  );
}
