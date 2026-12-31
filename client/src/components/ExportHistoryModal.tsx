import { useId, useRef, useState } from 'react';
import { AlertTriangle, Download, X } from 'lucide-react';
import { ModalFrame } from './Modal';

export function ExportHistoryModal({
  count,
  endpoint = '/api/history/export',
  title = 'Export history',
  defaultFilenamePrefix = 'apiman-history',
  primaryFormat = 'json',
  onClose,
}: {
  count: number;
  endpoint?: string;
  title?: string;
  defaultFilenamePrefix?: string;
  primaryFormat?: 'json' | 'xml';
  onClose: () => void;
}) {
  const titleId = useId();
  const exportBtnRef = useRef<HTMLButtonElement>(null);
  const [format, setFormat] = useState<'json' | 'xml' | 'txt'>(primaryFormat);
  const [redact, setRedact] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleExport() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const params = new URLSearchParams({ format, redact: redact ? 'true' : 'false' });
      const result = await fetch(`${endpoint}?${params.toString()}`, {
        cache: 'no-store',
        headers: { 'X-Apiman-Client': 'local-ui' },
      });
      if (!result.ok) {
        let message = `Could not export request history (HTTP ${result.status}).`;
        try {
          const payload = (await result.json()) as { error?: string };
          if (payload.error) message = payload.error;
        } catch {
          /* Ignore JSON parse errors on non-JSON failure responses. */
        }
        throw new Error(message);
      }

      const blob = await result.blob();
      const disposition = result.headers.get('content-disposition') ?? '';
      const match = disposition.match(/filename="([^"]+)"/);
      const filename = match?.[1] ?? `${defaultFilenamePrefix}.${format}`;
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not export request history.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalFrame
      open
      role="dialog"
      labelledBy={titleId}
      onClose={() => { if (!busy) onClose(); }}
      initialFocusRef={exportBtnRef}
    >
        <header className="panel-heading flex items-center justify-between gap-2 px-4 py-3">
          <h2 id={titleId} className="inline-flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Download size={15} aria-hidden="true" className="text-sky-300" />
            {title}
          </h2>
          <button
            type="button"
            aria-label="Close export history dialog"
            disabled={busy}
            onClick={onClose}
            className="icon-button -mr-1.5 !h-8 !w-8"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <div className="space-y-4 px-4 py-4">
          <div role="note" className="flex items-start gap-2.5 rounded-lg border border-amber-400/30 bg-amber-500/10 p-3 text-xs leading-5 text-amber-100">
            <AlertTriangle size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-amber-300" />
            <p>
              Exported history ({count} {count === 1 ? 'entry' : 'entries'}) may contain bearer tokens, API keys, cookies, or personal response data. Store the file safely and do not commit or share it.
            </p>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-xs font-medium text-slate-300">Format</legend>
            <div className="grid grid-cols-2 gap-2">
              <label className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${format === primaryFormat ? 'border-sky-400/60 bg-sky-500/10 text-slate-100' : 'border-white/10 text-slate-300 hover:bg-white/[0.04]'}`}>
                <input type="radio" name="export-format" value={primaryFormat} checked={format === primaryFormat} onChange={() => setFormat(primaryFormat)} className="accent-sky-400" />
                {primaryFormat.toUpperCase()}
              </label>
              <label className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${format === 'txt' ? 'border-sky-400/60 bg-sky-500/10 text-slate-100' : 'border-white/10 text-slate-300 hover:bg-white/[0.04]'}`}>
                <input type="radio" name="export-format" value="txt" checked={format === 'txt'} onChange={() => setFormat('txt')} className="accent-sky-400" />
                TXT
              </label>
            </div>
          </fieldset>

          <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-5 text-slate-300">
            <input type="checkbox" checked={redact} onChange={(event) => setRedact(event.target.checked)} className="mt-1 accent-sky-400" />
            <span>Redact sensitive headers (Authorization, Cookie, Set-Cookie, X-API-Key)</span>
          </label>

          {error && (
            <p role="alert" className="rounded border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
              {error}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button type="button" disabled={busy} onClick={onClose} className="secondary-button min-w-[84px]">
              Cancel
            </button>
            <button
              ref={exportBtnRef}
              type="button"
              disabled={busy}
              onClick={() => void handleExport()}
              className="send-button inline-flex min-h-[36px] min-w-[100px] items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-white"
            >
              {busy ? <span className="spinner" aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
              {busy ? 'Exporting…' : 'Export'}
            </button>
          </div>
        </div>
    </ModalFrame>
  );
}
