import { useMemo, useRef, useState } from 'react';
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { json } from '@codemirror/lang-json';
import {
  AlertTriangle,
  Check,
  ClipboardPaste,
  Copy,
  KeyRound,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { editorSearchExtension, openEditorSearch } from '../utils/editorSearch';
import { isMac } from '../utils/http';
import { decodeJwt } from '../utils/jwt';
import { useTheme } from '../theme';

const JSON_SEARCH_EXTENSIONS = [json(), editorSearchExtension];

export function WebTokenView() {
  const { theme } = useTheme();
  const payloadEditorRef = useRef<ReactCodeMirrorRef | null>(null);
  const [token, setToken] = useState('');
  const [notice, setNotice] = useState('');
  const [copiedTarget, setCopiedTarget] = useState<'token' | 'header' | 'payload' | null>(null);

  const decoded = useMemo(() => (token.trim() ? decodeJwt(token) : null), [token]);

  async function pasteToken() {
    try {
      const text = await navigator.clipboard.readText();
      setToken(text);
      setNotice('');
    } catch {
      setNotice('Clipboard read permission was denied. Paste manually with Ctrl/⌘+V.');
    }
  }

  async function copyText(target: 'token' | 'header' | 'payload', value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedTarget(target);
      window.setTimeout(() => setCopiedTarget(null), 1400);
    } catch {
      setNotice('Could not copy to the clipboard.');
    }
  }

  const alg = decoded?.ok && decoded.header && typeof decoded.header.alg === 'string' ? decoded.header.alg : null;
  const typ = decoded?.ok && decoded.header && typeof decoded.header.typ === 'string' ? decoded.header.typ : null;
  const timingClass = decoded?.ok
    ? decoded.claims.timingStatus === 'expired'
      ? 'bg-rose-500/15 text-rose-200 ring-rose-400/30'
      : decoded.claims.timingStatus === 'not-yet-valid'
        ? 'bg-amber-500/15 text-amber-200 ring-amber-400/30'
        : decoded.claims.timingStatus === 'valid'
          ? 'bg-emerald-500/15 text-emerald-200 ring-emerald-400/30'
          : 'bg-slate-500/15 text-slate-300 ring-slate-400/25'
    : '';

  return (
    <main className="workspace flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pt-3 sm:px-4 sm:pt-4">
      <section aria-label="JWT input" className="panel shrink-0 overflow-hidden">
        <div className="panel-heading flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-200">
              <KeyRound size={14} aria-hidden="true" className="text-sky-300" />
              Web Token (JWT Decoder)
            </h1>
            <span
              role="note"
              className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-200 ring-1 ring-amber-400/30"
            >
              <ShieldAlert size={12} aria-hidden="true" />
              Decoded only — signature NOT verified
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button type="button" className="ghost-button !min-h-[28px] !px-2 !text-xs" onClick={() => void pasteToken()}>
              <ClipboardPaste size={13} aria-hidden="true" /> Paste
            </button>
            <button type="button" className="ghost-button !min-h-[28px] !px-2 !text-xs" disabled={!token} onClick={() => void copyText('token', token)}>
              {copiedTarget === 'token' ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
              {copiedTarget === 'token' ? 'Copied' : 'Copy'}
            </button>
            <button type="button" className="ghost-button !min-h-[28px] !px-2 !text-xs" disabled={!token} onClick={() => { setToken(''); setNotice(''); }}>
              <Trash2 size={13} aria-hidden="true" /> Clear
            </button>
          </div>
        </div>
        <div className="p-3">
          <label htmlFor="jwt-token-input" className="sr-only">JWT token</label>
          <textarea
            id="jwt-token-input"
            value={token}
            onChange={(event) => { setToken(event.target.value); if (notice) setNotice(''); }}
            placeholder="Paste a JWT (e.g. eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9... or Bearer eyJ...)"
            spellCheck={false}
            rows={3}
            className="w-full resize-y rounded-lg border border-white/10 bg-[var(--surface-inset)] px-3 py-2 font-mono text-xs leading-5 text-slate-100 outline-none placeholder:text-slate-500 focus:border-[var(--focus)]"
          />
          <p className="mt-1.5 text-[11px] text-slate-400">
            Tokens are decoded locally in your browser and are never sent to the server or saved.
          </p>
        </div>
      </section>

      {notice && (
        <p role="alert" className="shrink-0 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
          {notice}
        </p>
      )}

      {decoded && !decoded.ok && (
        <div role="alert" className="flex shrink-0 items-start gap-2 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-100">
          <AlertTriangle size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-rose-300" />
          <span>{decoded.error}</span>
        </div>
      )}

      {decoded?.ok && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 px-0.5 text-xs">
          {decoded.tokenFormat === 'payload-signature' && (
            <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 font-medium text-indigo-200 ring-1 ring-indigo-400/25">
              2-segment token (payload.signature — no header)
            </span>
          )}
          {alg && <span className="rounded-md bg-sky-500/15 px-2 py-0.5 font-mono text-sky-200 ring-1 ring-sky-400/25">alg: {alg}</span>}
          {typ && <span className="rounded-md bg-slate-500/20 px-2 py-0.5 font-mono text-slate-200 ring-1 ring-slate-400/25">typ: {typ}</span>}
          <span role="status" className={`rounded-md px-2 py-0.5 font-medium ring-1 ${timingClass}`}>
            {decoded.claims.timingLabel}
          </span>
          <span className="text-slate-400">
            Signature: {decoded.signature ? `${decoded.signature.slice(0, 14)}… (${decoded.signature.length} chars)` : 'none'}
          </span>
        </div>
      )}

      <div className="grid min-h-[260px] flex-1 grid-cols-1 gap-3 lg:grid-cols-2">
        <section aria-label="Decoded Header" className="panel flex min-h-[220px] flex-col overflow-hidden">
          <div className="panel-heading flex h-10 shrink-0 items-center justify-between gap-2 px-3">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-300">Decoded Header</h2>
            <button
              type="button"
              className="ghost-button !min-h-[26px] !px-2 !text-xs"
              disabled={!decoded?.ok || !decoded.headerJson}
              onClick={() => decoded?.ok && decoded.headerJson && void copyText('header', decoded.headerJson)}
            >
              {copiedTarget === 'header' ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
              {copiedTarget === 'header' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <div className="min-h-[160px] flex-1">
            {decoded?.ok && decoded.tokenFormat === 'payload-signature' ? (
              <div className="grid h-full min-h-[160px] place-items-center p-4 text-center text-xs text-slate-400">
                This 2-segment token (such as an APIman bearer token) does not include a separate header segment.
              </div>
            ) : (
              <CodeMirror
                value={decoded?.ok ? decoded.headerJson : ''}
                extensions={[json()]}
                theme={theme}
                height="100%"
                className="cm-fill"
                aria-label="Decoded Header JSON"
                editable={false}
                placeholder="Header JSON will appear here"
                basicSetup={{ lineNumbers: true, foldGutter: false, highlightActiveLine: false }}
              />
            )}
          </div>
        </section>

        <section aria-label="Decoded Payload" className="panel flex min-h-[220px] flex-col overflow-hidden">
          <div className="panel-heading flex h-10 shrink-0 items-center justify-between gap-2 px-3">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-300">Decoded Payload</h2>
            <div className="flex items-center gap-1">
              <button
                type="button"
                className="ghost-button !min-h-[26px] !px-2 !text-xs"
                disabled={!decoded?.ok || !decoded.payloadJson}
                aria-label="Find in decoded payload"
                title={`Find (${isMac ? '⌘F' : 'Ctrl+F'})`}
                onClick={() => openEditorSearch(payloadEditorRef, false)}
              >
                <Search size={13} aria-hidden="true" /> Find
              </button>
              <button
                type="button"
                className="ghost-button !min-h-[26px] !px-2 !text-xs"
                disabled={!decoded?.ok}
                onClick={() => decoded?.ok && void copyText('payload', decoded.payloadJson)}
              >
                {copiedTarget === 'payload' ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                {copiedTarget === 'payload' ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
          <div className="min-h-[160px] flex-1">
            <CodeMirror
              ref={payloadEditorRef}
              value={decoded?.ok ? decoded.payloadJson : ''}
              extensions={JSON_SEARCH_EXTENSIONS}
              theme={theme}
              height="100%"
              className="cm-fill cm-readonly"
              aria-label="Decoded Payload JSON"
              editable={false}
              placeholder="Payload JSON will appear here"
              basicSetup={{ lineNumbers: true, foldGutter: false, highlightActiveLine: false }}
            />
          </div>
          {decoded?.ok && (decoded.claims.iat || decoded.claims.nbf || decoded.claims.exp) && (
            <div className="shrink-0 space-y-1 border-t border-white/[0.08] px-3 py-2 text-[11px] text-slate-400">
              {decoded.claims.iat && <p><strong className="text-slate-300">iat:</strong> {decoded.claims.iat.formatted}</p>}
              {decoded.claims.nbf && <p><strong className="text-slate-300">nbf:</strong> {decoded.claims.nbf.formatted}</p>}
              {decoded.claims.exp && <p><strong className="text-slate-300">exp:</strong> {decoded.claims.exp.formatted}</p>}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
