import { useId, useRef } from 'react';
import { AlertTriangle, Download, X } from 'lucide-react';
import { ModalFrame } from '../Modal';

export function RunnerExportModal({
  open,
  redactExport,
  onRedactChange,
  onClose,
  onExport,
}: {
  open: boolean;
  redactExport: boolean;
  onRedactChange: (redact: boolean) => void;
  onClose: () => void;
  onExport: () => void;
}) {
  const exportTitleId = useId();
  const exportBtnRef = useRef<HTMLButtonElement>(null);

  return (
    <ModalFrame
      open={open}
      role="dialog"
      labelledBy={exportTitleId}
      onClose={onClose}
      initialFocusRef={exportBtnRef}
      className="panel flex w-full max-w-md flex-col overflow-hidden shadow-2xl"
    >
      <header className="panel-heading flex h-12 shrink-0 items-center justify-between gap-2 px-4">
        <h2 id={exportTitleId} className="font-semibold text-slate-100">Export Runner JSON</h2>
        <button type="button" aria-label="Close export dialog" className="icon-button" onClick={onClose}>
          <X size={16} aria-hidden="true" />
        </button>
      </header>
      <div className="space-y-3 p-4 text-xs text-slate-300">
        <div role="note" className="flex items-start gap-2 rounded-lg border border-amber-400/30 bg-amber-500/10 p-3 text-amber-100">
          <AlertTriangle size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-amber-300" />
          <p>Exported run files may contain tokens, API keys, cookies, or personal response data. Store the file safely.</p>
        </div>
        <label className="flex cursor-pointer items-start gap-2">
          <input
            type="checkbox"
            checked={redactExport}
            onChange={(event) => onRedactChange(event.target.checked)}
            className="mt-0.5 accent-sky-400"
          />
          <span>Redact sensitive headers (Authorization, Cookie, Set-Cookie, X-API-Key)</span>
        </label>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
          <button ref={exportBtnRef} type="button" className="send-button inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3.5 font-semibold text-white" onClick={onExport}>
            <Download size={14} aria-hidden="true" /> Export JSON
          </button>
        </div>
      </div>
    </ModalFrame>
  );
}
