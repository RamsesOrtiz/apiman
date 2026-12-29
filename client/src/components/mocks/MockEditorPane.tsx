import { useMemo, useRef, useState } from 'react';
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { json } from '@codemirror/lang-json';
import { AlignLeft, Check, Copy, Play, Plus, Replace, Search, Terminal, WrapText } from 'lucide-react';
import type { HttpMethod } from '../../types';
import { editorSearchExtension, lineWrappingExtension, openEditorSearch } from '../../utils/editorSearch';
import { isMac, methods, newRow } from '../../utils/http';
import { KeyValueEditor } from '../ui';
import { useTheme } from '../../theme';
import type { MockDraft } from './mockValidation';

const BODY_EXT = [json(), editorSearchExtension];
const BODY_WRAP_EXT = [json(), editorSearchExtension, lineWrappingExtension];

export function MockEditorPane({
  selectedId,
  draft,
  fieldErrors,
  previewUrl,
  limit,
  atLimit,
  saving,
  canSave,
  error,
  statusMsg,
  curlCopied,
  hasWorkbench,
  onChangeDraft,
  onOpenImportCurl,
  onCopyCurl,
  onTestInWorkbench,
  onSave,
}: {
  selectedId: string | null;
  draft: MockDraft;
  fieldErrors: Record<string, string>;
  previewUrl: string;
  limit: number;
  atLimit: boolean;
  saving: boolean;
  canSave: boolean;
  error: string;
  statusMsg: string;
  curlCopied: boolean;
  hasWorkbench: boolean;
  onChangeDraft: (updater: (prev: MockDraft) => MockDraft) => void;
  onOpenImportCurl: () => void;
  onCopyCurl: () => void;
  onTestInWorkbench: () => void;
  onSave: () => void;
}) {
  const { theme } = useTheme();
  const bodyEditorRef = useRef<ReactCodeMirrorRef | null>(null);
  const [wrapLines, setWrapLines] = useState(false);
  const bodyExtensions = useMemo(() => (wrapLines ? BODY_WRAP_EXT : BODY_EXT), [wrapLines]);

  function formatJsonBody() {
    if (!draft.body.trim()) return;
    try {
      const formatted = JSON.stringify(JSON.parse(draft.body), null, 2);
      onChangeDraft((d) => ({ ...d, body: formatted }));
    } catch {
      /* Inline validator already shows invalid JSON error. */
    }
  }

  return (
    <section aria-label="Mock editor" className="panel flex min-h-0 flex-col overflow-hidden">
      <div className="panel-heading flex h-11 shrink-0 flex-wrap items-center justify-between gap-2 px-3">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
          {selectedId ? 'Edit Mock' : 'New Mock'}
        </h2>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" className="ghost-button !min-h-[28px] !px-2 text-xs" onClick={onOpenImportCurl}>
            <Terminal size={13} aria-hidden="true" /> Import cURL
          </button>
          <button type="button" className="ghost-button !min-h-[28px] !px-2 text-xs" disabled={!draft.name.trim()} onClick={onCopyCurl}>
            {curlCopied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
            {curlCopied ? 'Copied' : 'Copy cURL'}
          </button>
          <button
            type="button"
            className="secondary-button !min-h-[28px] !px-2.5 text-xs"
            disabled={!hasWorkbench || !selectedId || !draft.isActive}
            onClick={onTestInWorkbench}
            title={
              !hasWorkbench
                ? 'Workbench feature is disabled for your account'
                : !selectedId
                  ? 'Save mock first'
                  : !draft.isActive
                    ? 'Activate mock to test it'
                    : 'Open mock URL in Workbench'
            }
          >
            <Play size={12} aria-hidden="true" /> Test in Workbench
          </button>
          <button
            type="button"
            disabled={!canSave}
            onClick={onSave}
            className="send-button inline-flex min-h-[28px] items-center rounded-md px-3 text-xs font-semibold text-white disabled:!cursor-not-allowed disabled:opacity-45"
          >
            {saving ? 'Saving…' : selectedId ? 'Update Mock' : 'Create Mock'}
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-xs">
        {error && <p role="alert" className="rounded border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-rose-100">{error}</p>}
        {statusMsg && <p role="status" className="rounded border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-emerald-100">{statusMsg}</p>}
        {atLimit && (
          <p role="alert" className="rounded border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-amber-100">
            Mock limit reached ({limit} max per user). Delete an existing mock to create a new one.
          </p>
        )}

        <div className="grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_110px_96px_96px]">
          <label className="space-y-1">
            <span className="text-slate-300">Mock name</span>
            <input
              value={draft.name}
              onChange={(e) => onChangeDraft((d) => ({ ...d, name: e.target.value }))}
              placeholder="users"
              className="form-input !h-9 font-mono text-xs"
              spellCheck={false}
            />
            {fieldErrors.name && <span role="alert" className="block text-[11px] text-rose-300">{fieldErrors.name}</span>}
          </label>
          <label className="space-y-1">
            <span className="text-slate-300">Method</span>
            <select
              value={draft.method}
              onChange={(e) => onChangeDraft((d) => ({ ...d, method: e.target.value as HttpMethod }))}
              className="form-input !h-9 text-xs"
            >
              {methods.map((m) => (
                <option key={m} value={m} className="bg-slate-900 text-slate-200">{m}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-slate-300">Status</span>
            <input
              type="number"
              min={100}
              max={599}
              value={draft.statusCode}
              onChange={(e) => onChangeDraft((d) => ({ ...d, statusCode: e.target.value }))}
              className="form-input !h-9 font-mono text-xs"
            />
            {fieldErrors.statusCode && <span role="alert" className="block text-[11px] text-rose-300">{fieldErrors.statusCode}</span>}
          </label>
          <label className="space-y-1">
            <span className="text-slate-300">Delay (ms)</span>
            <input
              type="number"
              min={0}
              max={5000}
              value={draft.delayMs}
              onChange={(e) => onChangeDraft((d) => ({ ...d, delayMs: e.target.value }))}
              className="form-input !h-9 font-mono text-xs"
            />
            {fieldErrors.delayMs && <span role="alert" className="block text-[11px] text-rose-300">{fieldErrors.delayMs}</span>}
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-[var(--surface-inset)] px-3 py-2">
          <code className="min-w-0 flex-1 break-all font-mono text-[11px] text-sky-300">{previewUrl}</code>
          <label className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap text-xs text-slate-200">
            <input
              type="checkbox"
              checked={draft.isActive}
              onChange={(e) => onChangeDraft((d) => ({ ...d, isActive: e.target.checked }))}
              className="accent-emerald-400"
            />
            Active
          </label>
        </div>

        <section className="overflow-hidden rounded-lg border border-white/10">
          <div className="panel-heading flex h-9 items-center justify-between px-3">
            <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-300">Response Headers</h3>
            <button
              type="button"
              className="ghost-button !min-h-[24px] !px-2 text-xs"
              onClick={() => onChangeDraft((d) => ({ ...d, headers: [...d.headers, newRow()] }))}
            >
              <Plus size={13} aria-hidden="true" /> Add header
            </button>
          </div>
          {fieldErrors.headers && <p role="alert" className="px-3 py-1.5 text-[11px] text-rose-300">{fieldErrors.headers}</p>}
          <KeyValueEditor
            noun="Header"
            rows={draft.headers}
            focusRowId={null}
            onChange={(headers) => onChangeDraft((d) => ({ ...d, headers }))}
            emptyTitle="No response headers"
            emptyHint="Add headers like Content-Type: application/json."
          />
        </section>

        <section className="overflow-hidden rounded-lg border border-white/10">
          <div className="editor-toolbar gap-2">
            <span>Response Body</span>
            <div className="flex items-center gap-1">
              <button type="button" className="ghost-button !min-h-[24px] !px-2 text-xs" disabled={!draft.body.length} onClick={() => openEditorSearch(bodyEditorRef, false)} aria-label="Find in mock body" title={`Find (${isMac ? '⌘F' : 'Ctrl+F'})`}>
                <Search size={12} aria-hidden="true" /> Find
              </button>
              <button type="button" className="ghost-button !min-h-[24px] !px-2 text-xs" disabled={!draft.body.length} onClick={() => openEditorSearch(bodyEditorRef, true)} aria-label="Replace in mock body" title={`Replace (${isMac ? '⌘H' : 'Ctrl+H'})`}>
                <Replace size={12} aria-hidden="true" /> Replace
              </button>
              <button type="button" className={`ghost-button !min-h-[24px] !px-2 text-xs ${wrapLines ? 'bg-white/10 text-white' : ''}`} aria-pressed={wrapLines} onClick={() => setWrapLines((w) => !w)}>
                <WrapText size={12} aria-hidden="true" /> Wrap
              </button>
              <button type="button" className="ghost-button !min-h-[24px] !px-2 text-xs" disabled={!draft.body.trim()} onClick={formatJsonBody}>
                <AlignLeft size={12} aria-hidden="true" /> Format
              </button>
            </div>
          </div>
          {fieldErrors.body && <p role="alert" className="border-b border-rose-400/20 bg-rose-500/10 px-3 py-1.5 text-[11px] text-rose-200">{fieldErrors.body}</p>}
          <div className="h-[220px]">
            <CodeMirror
              ref={bodyEditorRef}
              value={draft.body}
              onChange={(value) => onChangeDraft((d) => ({ ...d, body: value }))}
              extensions={bodyExtensions}
              theme={theme}
              height="100%"
              className="cm-fill"
              aria-label="Mock response body"
              basicSetup={{ lineNumbers: true, foldGutter: false, highlightActiveLine: false }}
            />
          </div>
        </section>
      </div>
    </section>
  );
}
