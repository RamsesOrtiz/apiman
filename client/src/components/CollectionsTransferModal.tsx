import { useId, useRef, useState } from 'react';
import { AlertTriangle, Download, Upload, X } from 'lucide-react';
import { ModalFrame } from './Modal';
import { IconButton } from './ui';

/** Modal to export or import saved collections and requests as JSON (redacted by default). */
export function CollectionsTransferModal({
  workspaceId,
  onImported,
  onClose,
}: {
  workspaceId: string | null;
  onImported: () => Promise<void>;
  onClose: () => void;
}) {
  const titleId = useId();
  const exportBtnRef = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [redactSecrets, setRedactSecrets] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  async function handleExport() {
    if (!workspaceId || busy) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const res = await fetch(
        `/api/workspaces/${encodeURIComponent(workspaceId)}/export?redact=${redactSecrets ? 'true' : 'false'}`,
        { cache: 'no-store', headers: { 'X-Apiman-Client': 'local-ui' } },
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? 'Could not export collections.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'apiman-collections.json';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setStatus('Collections exported.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not export collections.');
    } finally {
      setBusy(false);
    }
  }

  async function handleImportFile(file: File | undefined) {
    if (!file || !workspaceId || busy) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const rawText = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        throw new Error('Selected file is not valid JSON.');
      }
      const res = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' },
        body: JSON.stringify(parsed),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        collectionsCreated?: number;
        requestsImported?: number;
      };
      if (!res.ok) throw new Error(body.error ?? 'Could not import collections.');
      await onImported();
      setStatus(`Imported ${body.requestsImported ?? 0} request(s) (${body.collectionsCreated ?? 0} new collection(s)).`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not import collections.');
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  return (
    <ModalFrame
      open
      role="dialog"
      labelledBy={titleId}
      onClose={onClose}
      initialFocusRef={exportBtnRef}
      className="panel flex w-full max-w-md flex-col overflow-hidden shadow-2xl"
    >
      <header className="panel-heading flex h-12 shrink-0 items-center justify-between gap-2 px-4">
        <h2 id={titleId} className="font-semibold text-slate-100">Export / Import collections</h2>
        <IconButton label="Close export/import collections" onClick={onClose}><X size={16} /></IconButton>
      </header>
      <div className="space-y-4 p-4 text-sm text-slate-200">
        {error && <p role="alert" className="rounded border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">{error}</p>}
        {status && <p role="status" className="rounded border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100">{status}</p>}

        <section className="space-y-2 rounded-lg border border-white/10 bg-[var(--surface-inset)] p-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-300">Export JSON</h3>
          <label className="flex cursor-pointer items-start gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={redactSecrets}
              onChange={(event) => setRedactSecrets(event.target.checked)}
              className="mt-0.5 accent-sky-400"
            />
            <span>Redact auth credentials and sensitive headers (recommended)</span>
          </label>
          {!redactSecrets && (
            <p role="note" className="flex items-start gap-1.5 rounded border border-amber-400/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-100">
              <AlertTriangle size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-amber-300" />
              Unredacted exports may contain plaintext API keys, tokens, and cookies. Store carefully.
            </p>
          )}
          <button ref={exportBtnRef} type="button" disabled={busy || !workspaceId} onClick={() => void handleExport()} className="secondary-button w-full">
            <Download size={15} aria-hidden="true" /> Export collections JSON
          </button>
        </section>

        <section className="space-y-2 rounded-lg border border-white/10 bg-[var(--surface-inset)] p-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-300">Import JSON</h3>
          <p className="text-xs text-slate-400">Adds collections and saved requests from an APIman export file into your Personal workspace.</p>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            aria-label="Import collections JSON file"
            className="hidden"
            onChange={(event) => void handleImportFile(event.target.files?.[0])}
          />
          <button type="button" disabled={busy || !workspaceId} onClick={() => fileInputRef.current?.click()} className="secondary-button w-full">
            <Upload size={15} aria-hidden="true" /> Choose JSON file to import
          </button>
        </section>
      </div>
    </ModalFrame>
  );
}
