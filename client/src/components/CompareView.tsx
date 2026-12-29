import { useEffect, useRef, useState } from 'react';
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { json } from '@codemirror/lang-json';
import {
  Braces,
  Check,
  ClipboardPaste,
  Copy,
  FileText,
  GitCompareArrows,
  Pencil,
  Replace,
  Search,
  Trash2,
  WrapText,
} from 'lucide-react';
import { canonicalizeJson, computeLineDiff, type DiffLine, type DiffResult } from '../utils/diff';
import { editorSearchExtension, lineWrappingExtension, openEditorSearch } from '../utils/editorSearch';
import { isMac } from '../utils/http';
import { useTheme } from '../theme';

type CompareMode = 'json' | 'txt';
const JSON_EXTENSIONS = [json(), editorSearchExtension];
const JSON_WRAP_EXTENSIONS = [json(), editorSearchExtension, lineWrappingExtension];
const EMPTY_EXTENSIONS = [editorSearchExtension];
const EMPTY_WRAP_EXTENSIONS = [editorSearchExtension, lineWrappingExtension];

function DiffColumn({ title, lines, wrap }: { title: string; lines: DiffLine[]; wrap: boolean }) {
  return (
    <section className="panel flex min-h-0 flex-col overflow-hidden">
      <div className="panel-heading flex h-10 shrink-0 items-center justify-between px-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-300">{title}</h3>
      </div>
      <div className="min-h-0 flex-1 overflow-auto bg-[var(--surface-inset)] font-mono text-xs leading-5">
        {lines.length === 0 ? (
          <p className="p-4 text-slate-500">(empty)</p>
        ) : (
          <div className={wrap ? 'w-full' : 'min-w-max'}>
            {lines.map((line, index) => {
              const rowStyle =
                line.kind === 'added'
                  ? 'bg-emerald-500/15 text-emerald-100'
                  : line.kind === 'removed'
                    ? 'bg-rose-500/15 text-rose-100'
                    : line.kind === 'empty'
                      ? 'bg-slate-900/50 text-slate-600'
                      : 'text-slate-300';
              const marker =
                line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' ';
              const markerStyle =
                line.kind === 'added'
                  ? 'text-emerald-300'
                  : line.kind === 'removed'
                    ? 'text-rose-300'
                    : 'text-slate-600';
              return (
                <div key={index} className={`flex ${wrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'} ${rowStyle}`}>
                  <span className="w-10 shrink-0 select-none border-r border-white/[0.06] px-2 text-right text-slate-500">
                    {line.lineNumber ?? ''}
                  </span>
                  <span className={`w-5 shrink-0 select-none text-center font-bold ${markerStyle}`}>
                    {marker}
                  </span>
                  <span className="min-w-0 flex-1 pr-4">{line.text || ' '}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

export function CompareView({
  incomingLeft,
  incomingRight,
  onConsumeIncomingLeft,
  onConsumeIncomingRight,
}: {
  incomingLeft: string | null;
  incomingRight?: string | null;
  onConsumeIncomingLeft: () => void;
  onConsumeIncomingRight?: () => void;
}) {
  const { theme } = useTheme();
  const leftEditorRef = useRef<ReactCodeMirrorRef | null>(null);
  const rightEditorRef = useRef<ReactCodeMirrorRef | null>(null);
  const [mode, setMode] = useState<CompareMode>('json');
  const [sortKeys, setSortKeys] = useState(true);
  const [wrap, setWrap] = useState(true);
  const [leftText, setLeftText] = useState('');
  const [rightText, setRightText] = useState('');
  const [diff, setDiff] = useState<DiffResult | null>(null);
  const [warning, setWarning] = useState('');
  const [copiedSide, setCopiedSide] = useState<'left' | 'right' | null>(null);

  useEffect(() => {
    if (incomingLeft !== null) {
      setLeftText(incomingLeft);
      setDiff(null);
      setWarning('');
      onConsumeIncomingLeft();
    }
  }, [incomingLeft, onConsumeIncomingLeft]);

  useEffect(() => {
    if (incomingRight !== undefined && incomingRight !== null) {
      setRightText(incomingRight);
      setDiff(null);
      setWarning('');
      onConsumeIncomingRight?.();
    }
  }, [incomingRight, onConsumeIncomingRight]);

  function runCompare() {
    setWarning('');
    if (mode === 'json') {
      const leftNorm = canonicalizeJson(leftText, sortKeys);
      const rightNorm = canonicalizeJson(rightText, sortKeys);
      const warnings: string[] = [];
      if (leftNorm.error) warnings.push(`Left JSON warning: ${leftNorm.error} (comparing as raw text)`);
      if (rightNorm.error) warnings.push(`Right JSON warning: ${rightNorm.error} (comparing as raw text)`);
      if (warnings.length) setWarning(warnings.join(' · '));
      setDiff(computeLineDiff(leftNorm.value, rightNorm.value));
    } else {
      setDiff(computeLineDiff(leftText, rightText));
    }
  }

  function clearBoth() {
    setLeftText('');
    setRightText('');
    setDiff(null);
    setWarning('');
  }

  async function pasteSide(side: 'left' | 'right') {
    try {
      const text = await navigator.clipboard.readText();
      if (side === 'left') setLeftText(text);
      else setRightText(text);
      setDiff(null);
      setWarning('');
    } catch {
      setWarning('Clipboard read permission was denied. Paste manually with Ctrl/⌘+V.');
    }
  }

  async function copySide(side: 'left' | 'right') {
    try {
      await navigator.clipboard.writeText(side === 'left' ? leftText : rightText);
      setCopiedSide(side);
      window.setTimeout(() => setCopiedSide(null), 1400);
    } catch {
      setWarning('Could not copy to the clipboard.');
    }
  }

  const hasAnyInput = leftText.length > 0 || rightText.length > 0;
  const hasDiff = diff !== null;
  const noDifferences = diff !== null && !diff.tooLarge && diff.added === 0 && diff.removed === 0;
  const extensions =
    mode === 'json'
      ? (wrap ? JSON_WRAP_EXTENSIONS : JSON_EXTENSIONS)
      : (wrap ? EMPTY_WRAP_EXTENSIONS : EMPTY_EXTENSIONS);

  return (
    <main className="workspace flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pt-3 sm:px-4 sm:pt-4">
      <section aria-label="Compare controls" className="panel flex shrink-0 flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Compare format" className="inline-flex rounded-lg border border-white/10 bg-[var(--surface-inset)] p-0.5">
            <button
              type="button"
              aria-pressed={mode === 'json'}
              onClick={() => { setMode('json'); setDiff(null); setWarning(''); }}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium ${mode === 'json' ? 'bg-slate-700/80 text-white' : 'text-slate-400 hover:text-slate-100'}`}
            >
              <Braces size={13} aria-hidden="true" /> JSON
            </button>
            <button
              type="button"
              aria-pressed={mode === 'txt'}
              onClick={() => { setMode('txt'); setDiff(null); setWarning(''); }}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium ${mode === 'txt' ? 'bg-slate-700/80 text-white' : 'text-slate-400 hover:text-slate-100'}`}
            >
              <FileText size={13} aria-hidden="true" /> TXT
            </button>
          </div>
          {mode === 'json' && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={sortKeys}
                onChange={(event) => { setSortKeys(event.target.checked); setDiff(null); }}
                className="accent-sky-400"
              />
              Sort keys
            </label>
          )}
          {diff && !diff.tooLarge && (
            <span
              role="status"
              className={`rounded-md px-2 py-0.5 text-xs font-medium ring-1 ${
                noDifferences
                  ? 'bg-emerald-500/15 text-emerald-200 ring-emerald-400/30'
                  : 'bg-sky-500/15 text-sky-200 ring-sky-400/30'
              }`}
            >
              {noDifferences
                ? 'No differences found'
                : `${diff.added} added · ${diff.removed} removed · ${diff.unchanged} unchanged`}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={wrap}
            onClick={() => setWrap((w) => !w)}
            title="Toggle line wrapping"
            className={`secondary-button !min-h-[34px] text-xs ${wrap ? 'border-sky-400/40 bg-sky-500/15 text-sky-100' : ''}`}
          >
            <WrapText size={14} aria-hidden="true" /> Wrap
          </button>
          <button type="button" className="secondary-button !min-h-[34px] text-xs" disabled={!hasAnyInput && !hasDiff} onClick={clearBoth}>
            <Trash2 size={14} aria-hidden="true" /> Clear both
          </button>
          {hasDiff ? (
            <button type="button" className="secondary-button !min-h-[34px] text-xs" onClick={() => setDiff(null)}>
              <Pencil size={14} aria-hidden="true" /> Edit inputs
            </button>
          ) : null}
          <button type="button" className="send-button inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-white disabled:!cursor-not-allowed disabled:opacity-45" disabled={!hasAnyInput} onClick={runCompare}>
            <GitCompareArrows size={14} aria-hidden="true" /> Compare
          </button>
        </div>
      </section>

      {warning && (
        <p role="alert" className="shrink-0 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
          {warning}
        </p>
      )}

      {diff?.tooLarge && (
        <p role="alert" className="shrink-0 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
          Inputs are too large to diff safely in the browser. Reduce input size and try again.
        </p>
      )}

      {hasDiff && !diff.tooLarge ? (
        <div className="grid min-h-[320px] flex-1 grid-cols-1 gap-3 lg:grid-cols-2">
          <DiffColumn title="Reference (Left)" lines={diff.left} wrap={wrap} />
          <DiffColumn title="Compared (Right)" lines={diff.right} wrap={wrap} />
        </div>
      ) : (
        <div className="grid min-h-[320px] flex-1 grid-cols-1 gap-3 lg:grid-cols-2">
          {(['left', 'right'] as const).map((side) => {
            const label = side === 'left' ? 'Reference (Left)' : 'Compared (Right)';
            const value = side === 'left' ? leftText : rightText;
            const onChange = side === 'left' ? setLeftText : setRightText;
            const editorRef = side === 'left' ? leftEditorRef : rightEditorRef;
            return (
              <section key={side} aria-label={label} className="panel flex min-h-[260px] flex-col overflow-hidden">
                <div className="panel-heading flex h-10 shrink-0 items-center justify-between gap-2 px-3">
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-300">{label}</h2>
                  <div className="flex items-center gap-1">
                    <button type="button" className="ghost-button !min-h-[26px] !px-2 !text-xs" disabled={!value} aria-label={`Find in ${label}`} title={`Find (${isMac ? '⌘F' : 'Ctrl+F'})`} onClick={() => openEditorSearch(editorRef, false)}>
                      <Search size={13} aria-hidden="true" /> <span className="hidden sm:inline">Find</span>
                    </button>
                    <button type="button" className="ghost-button !min-h-[26px] !px-2 !text-xs" disabled={!value} aria-label={`Replace in ${label}`} title={`Replace (${isMac ? '⌘H' : 'Ctrl+H'})`} onClick={() => openEditorSearch(editorRef, true)}>
                      <Replace size={13} aria-hidden="true" /> <span className="hidden sm:inline">Replace</span>
                    </button>
                    <button type="button" className="ghost-button !min-h-[26px] !px-2 !text-xs" onClick={() => void pasteSide(side)}>
                      <ClipboardPaste size={13} aria-hidden="true" /> Paste
                    </button>
                    <button type="button" className="ghost-button !min-h-[26px] !px-2 !text-xs" disabled={!value} onClick={() => void copySide(side)}>
                      {copiedSide === side ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                      {copiedSide === side ? 'Copied' : 'Copy'}
                    </button>
                    <button type="button" className="ghost-button !min-h-[26px] !px-2 !text-xs" disabled={!value} onClick={() => { onChange(''); setDiff(null); }}>
                      Clear
                    </button>
                  </div>
                </div>
                <div className="min-h-[180px] flex-1">
                  <CodeMirror
                    ref={editorRef}
                    value={value}
                    onChange={(next) => { onChange(next); if (diff) setDiff(null); }}
                    extensions={extensions}
                    theme={theme}
                    height="100%"
                    className="cm-fill"
                    aria-label={label}
                    placeholder={mode === 'json' ? '{\n  "paste": "json here"\n}' : 'Paste text here'}
                    basicSetup={{ lineNumbers: true, foldGutter: false, highlightActiveLine: false }}
                  />
                </div>
              </section>
            );
          })}
        </div>
      )}
    </main>
  );
}
