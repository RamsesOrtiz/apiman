import { useRef, useId, useState, type FormEvent } from 'react';
import { Terminal, X } from 'lucide-react';
import { parseCurl, type ParsedCurlRequest } from '../utils/curl';
import { ModalFrame } from './Modal';

export function ImportCurlModal({
  onImport,
  onClose,
}: {
  onImport: (req: ParsedCurlRequest) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [command, setCommand] = useState('');
  const [error, setError] = useState('');

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = parseCurl(command);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onImport(result.request);
    onClose();
  }

  return (
    <ModalFrame
      open
      role="dialog"
      labelledBy={titleId}
      onClose={onClose}
      initialFocusRef={textRef}
      className="panel w-full max-w-lg shadow-2xl"
    >
      <header className="panel-heading flex items-center justify-between gap-2 px-4 py-3">
        <h2 id={titleId} className="inline-flex items-center gap-2 text-sm font-semibold text-slate-100">
          <Terminal size={15} className="text-sky-300" aria-hidden="true" />
          Import cURL
        </h2>
        <button type="button" aria-label="Close import cURL dialog" onClick={onClose} className="icon-button -mr-1.5 !h-8 !w-8">
          <X size={16} aria-hidden="true" />
        </button>
      </header>
      <form onSubmit={handleSubmit} className="space-y-3 px-4 py-4">
        <label htmlFor="curl-import-input" className="block text-xs text-slate-300">
          Paste a cURL command (parsed safely in your browser — never executed):
        </label>
        <textarea
          ref={textRef}
          id="curl-import-input"
          value={command}
          onChange={(event) => { setCommand(event.target.value); if (error) setError(''); }}
          placeholder={`curl -X POST 'https://api.example.com/items' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"name":"demo"}'`}
          rows={6}
          spellCheck={false}
          className="w-full resize-y rounded-lg border border-white/10 bg-[var(--surface-inset)] px-3 py-2 font-mono text-xs leading-5 text-slate-100 outline-none placeholder:text-slate-500 focus:border-[var(--focus)]"
        />
        {error && (
          <p role="alert" className="rounded border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="secondary-button">Cancel</button>
          <button
            type="submit"
            disabled={!command.trim()}
            className="send-button inline-flex min-h-[36px] items-center rounded-lg px-4 text-sm font-semibold text-white disabled:!cursor-not-allowed disabled:opacity-45"
          >
            Import
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}
