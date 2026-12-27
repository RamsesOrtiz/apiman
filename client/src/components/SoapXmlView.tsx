import { useMemo, useRef, useState } from 'react';
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { xml } from '@codemirror/lang-xml';
import {
  AlignLeft,
  Check,
  Code2,
  Copy,
  Download,
  FileDown,
  Plus,
  Replace,
  Save,
  Search,
  Send,
  WrapText,
  X,
} from 'lucide-react';
import type { KeyValueRow, ProxyAuthConfig, ProxyResponse } from '../types';
import { editorSearchExtension, lineWrappingExtension, openEditorSearch } from '../utils/editorSearch';
import { formatSize, isMac, newRow, readProxyResponse, statusMeta } from '../utils/http';
import { AuthEditor } from './AuthEditor';
import { ModalFrame } from './Modal';
import { KeyValueEditor, PrivateNetworkControl } from './ui';

const XML_EXT = [xml(), editorSearchExtension];
const XML_WRAP_EXT = [xml(), editorSearchExtension, lineWrappingExtension];
const UI_HEADERS = { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' } as const;

interface WsdlOperation {
  name: string;
  soapAction: string;
  endpointUrl: string;
  method: 'POST';
  contentType: string;
  envelope: string;
}

interface ParsedWsdl {
  targetNamespace: string;
  serviceUrl: string;
  soapVersion: '1.1' | '1.2';
  operations: WsdlOperation[];
}

function formatXml(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  const tokens = trimmed.replace(/>\s+</g, '><').split(/(?=<)|(?<=>)/).filter(Boolean);
  let indent = 0;
  const lines: string[] = [];
  for (const token of tokens) {
    if (/^<\//.test(token)) {
      indent = Math.max(0, indent - 1);
      lines.push(`${'  '.repeat(indent)}${token}`);
    } else if (/^<[^!?/][^>]*\/>$/.test(token) || /^<[!?]/.test(token)) {
      lines.push(`${'  '.repeat(indent)}${token}`);
    } else if (/^<[^!?/]/.test(token)) {
      lines.push(`${'  '.repeat(indent)}${token}`);
      indent += 1;
    } else if (token.trim()) {
      lines.push(`${'  '.repeat(indent)}${token.trim()}`);
    }
  }
  return lines.join('\n');
}

export function SoapXmlView({
  hasWorkbench,
  workspaceId,
  onSavedToWorkbench,
}: {
  hasWorkbench: boolean;
  workspaceId: string | null;
  onSavedToWorkbench: () => void;
}) {
  const reqEditorRef = useRef<ReactCodeMirrorRef | null>(null);
  const resEditorRef = useRef<ReactCodeMirrorRef | null>(null);
  const wsdlCloseBtnRef = useRef<HTMLButtonElement>(null);

  const [wsdlUrl, setWsdlUrl] = useState('');
  const [wsdlLoading, setWsdlLoading] = useState(false);
  const [wsdlError, setWsdlError] = useState('');
  const [wsdlData, setWsdlData] = useState<ParsedWsdl | null>(null);
  const [wsdlModalOpen, setWsdlModalOpen] = useState(false);

  const [method, setMethod] = useState<'GET' | 'POST'>('POST');
  const [url, setUrl] = useState('');
  const [allowPrivateNetwork, setAllowPrivateNetwork] = useState(false);
  const [reqTab, setReqTab] = useState<'Body' | 'Headers' | 'Auth'>('Body');
  const [headers, setHeaders] = useState<KeyValueRow[]>([
    { ...newRow(), key: 'Content-Type', value: 'text/xml; charset=utf-8', enabled: true },
  ]);
  const [auth, setAuth] = useState<ProxyAuthConfig>({ type: 'none' });
  const [body, setBody] = useState(
    '<?xml version="1.0" encoding="utf-8"?>\n<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">\n  <soap:Body>\n  </soap:Body>\n</soap:Envelope>',
  );
  const [wrapReq, setWrapReq] = useState(false);
  const [wrapRes, setWrapRes] = useState(false);
  const [showRawRes, setShowRawRes] = useState(false);

  const [busy, setBusy] = useState(false);
  const [requestError, setRequestError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [response, setResponse] = useState<ProxyResponse | null>(null);
  const [copied, setCopied] = useState(false);

  const reqExtensions = useMemo(() => (wrapReq ? XML_WRAP_EXT : XML_EXT), [wrapReq]);
  const resExtensions = useMemo(() => (wrapRes ? XML_WRAP_EXT : XML_EXT), [wrapRes]);
  const displayedResBody = useMemo(
    () => (response ? (showRawRes ? response.body : formatXml(response.body)) : ''),
    [response, showRawRes],
  );

  async function checkWsdl() {
    if (!wsdlUrl.trim() || wsdlLoading) return;
    setWsdlLoading(true);
    setWsdlError('');
    setStatusMsg('');
    try {
      const res = await fetch('/api/soap/wsdl', {
        method: 'POST',
        headers: UI_HEADERS,
        body: JSON.stringify({ url: wsdlUrl.trim(), allowPrivateNetwork }),
      });
      const data = (await res.json().catch(() => ({}))) as ParsedWsdl & { error?: string };
      if (!res.ok) throw new Error(data.error ?? `WSDL check failed (HTTP ${res.status}).`);
      setWsdlData(data);
      setWsdlModalOpen(true);
    } catch (cause) {
      setWsdlError(cause instanceof Error ? cause.message : 'Could not check WSDL.');
    } finally {
      setWsdlLoading(false);
    }
  }

  function importOperation(op: WsdlOperation) {
    setMethod(op.method);
    setUrl(op.endpointUrl);
    setBody(op.envelope);
    const nextHeaders: KeyValueRow[] = [
      { ...newRow(), key: 'Content-Type', value: op.contentType, enabled: true },
    ];
    if (op.soapAction) {
      nextHeaders.push({ ...newRow(), key: 'SOAPAction', value: `"${op.soapAction}"`, enabled: true });
    }
    setHeaders(nextHeaders);
    setReqTab('Body');
    setWsdlModalOpen(false);
    setStatusMsg(`Imported SOAP operation "${op.name}".`);
  }

  async function sendSoap() {
    if (!url.trim() || busy) return;
    setBusy(true);
    setRequestError('');
    setStatusMsg('');
    setResponse(null);
    const headerRecord: Record<string, string> = {};
    for (const h of headers) {
      if (h.enabled && h.key.trim()) headerRecord[h.key.trim()] = h.value;
    }
    try {
      const res = await fetch('/api/execute', {
        method: 'POST',
        headers: UI_HEADERS,
        body: JSON.stringify({
          method,
          url: url.trim(),
          headers: headerRecord,
          requestHeaders: headers,
          auth,
          body: method === 'POST' ? body : '',
          allowPrivateNetwork,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        throw new Error(typeof payload.error === 'string' ? payload.error : `Request failed (HTTP ${res.status}).`);
      }
      setResponse(readProxyResponse(payload));
    } catch (cause) {
      setRequestError(cause instanceof Error ? cause.message : 'SOAP/XML request failed.');
    } finally {
      setBusy(false);
    }
  }

  async function saveToWorkbench() {
    if (!hasWorkbench || !workspaceId || !url.trim()) return;
    setStatusMsg('');
    setRequestError('');
    let reqName = 'SOAP Request';
    try {
      const u = new URL(url.trim());
      const seg = u.pathname.split('/').filter(Boolean).pop();
      if (seg) reqName = `SOAP ${seg}`;
    } catch { /* keep default */ }
    const res = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/requests`, {
      method: 'POST',
      headers: UI_HEADERS,
      body: JSON.stringify({
        name: reqName.slice(0, 120),
        method,
        url: url.trim(),
        headers: headers.map(({ key, value, enabled }) => ({ key, value, enabled })),
        auth,
        body: method === 'POST' ? body : '',
        allowPrivateNetwork,
      }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      setRequestError(err.error ?? 'Could not save SOAP request.');
      return;
    }
    setStatusMsg('Saved request to Workbench.');
    onSavedToWorkbench();
  }

  async function copyResponse() {
    if (!response) return;
    try {
      await navigator.clipboard.writeText(displayedResBody);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      setRequestError('Could not copy response.');
    }
  }

  function downloadXml() {
    if (!response) return;
    const blob = new Blob([displayedResBody], { type: 'application/xml;charset=utf-8' });
    const objUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objUrl;
    link.download = 'response.xml';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(objUrl);
  }

  return (
    <main className="workspace flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pt-3 sm:px-4 sm:pt-4">
      {/* WSDL checker bar */}
      <section aria-label="WSDL importer" className="panel flex shrink-0 flex-wrap items-center gap-2 px-3 py-2 text-xs">
        <Code2 size={15} className="shrink-0 text-sky-300" aria-hidden="true" />
        <input
          type="url"
          value={wsdlUrl}
          onChange={(e) => setWsdlUrl(e.target.value)}
          placeholder="https://example.com/service?wsdl"
          aria-label="WSDL URL"
          className="form-input !h-9 min-w-[200px] flex-1 font-mono text-xs"
        />
        <button
          type="button"
          disabled={wsdlLoading || !wsdlUrl.trim()}
          onClick={() => void checkWsdl()}
          className="secondary-button !min-h-[34px] text-xs"
        >
          <FileDown size={13} aria-hidden="true" /> {wsdlLoading ? 'Checking…' : 'Check WSDL'}
        </button>
        <PrivateNetworkControl allowed={allowPrivateNetwork} onChange={setAllowPrivateNetwork} />
      </section>

      {wsdlError && <p role="alert" className="shrink-0 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">{wsdlError}</p>}
      {statusMsg && <p role="status" className="shrink-0 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100">{statusMsg}</p>}

      {/* Request URL bar */}
      <section aria-label="SOAP request" className="panel shrink-0 p-2.5">
        <div className="flex flex-wrap gap-2 sm:flex-nowrap">
          <select
            aria-label="SOAP HTTP method"
            value={method}
            onChange={(e) => setMethod(e.target.value as 'GET' | 'POST')}
            className="form-input !h-10 w-[100px] shrink-0 text-xs font-bold"
          >
            <option value="POST" className="bg-slate-900">POST</option>
            <option value="GET" className="bg-slate-900">GET</option>
          </select>
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com/soap/endpoint"
            aria-label="SOAP endpoint URL"
            className="form-input !h-10 min-w-[180px] flex-1 font-mono text-xs"
          />
          <button
            type="button"
            disabled={!hasWorkbench || !workspaceId || !url.trim()}
            onClick={() => void saveToWorkbench()}
            title={hasWorkbench ? 'Save as a Workbench request' : 'Workbench feature is disabled for your account'}
            className="secondary-button !min-h-[40px] text-xs disabled:!cursor-not-allowed disabled:opacity-45"
          >
            <Save size={14} aria-hidden="true" /> <span className="hidden sm:inline">Save</span>
          </button>
          <button
            type="button"
            disabled={busy || !url.trim()}
            onClick={() => void sendSoap()}
            className="send-button inline-flex h-10 items-center gap-1.5 rounded-lg px-4 text-xs font-semibold text-white disabled:opacity-45"
          >
            <Send size={14} aria-hidden="true" /> {busy ? 'Sending…' : 'Send'}
          </button>
        </div>
      </section>

      <div className="grid min-h-[340px] flex-1 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,46fr)_minmax(0,54fr)]">
        {/* Request editor */}
        <section aria-label="XML request editor" className="panel flex min-h-0 flex-col overflow-hidden">
          <div className="panel-heading flex h-10 shrink-0 items-center justify-between gap-2 px-2">
            <div className="inline-flex gap-1" role="tablist" aria-label="SOAP request tabs">
              {(['Body', 'Headers', 'Auth'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={reqTab === tab}
                  onClick={() => setReqTab(tab)}
                  className={`rounded px-2.5 py-1 text-xs font-medium ${reqTab === tab ? 'bg-slate-700/80 text-white' : 'text-slate-400 hover:text-slate-100'}`}
                >
                  {tab}
                </button>
              ))}
            </div>
            {reqTab === 'Headers' && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  className="ghost-button !min-h-[26px] !px-2 text-xs"
                  onClick={() => setHeaders((h) => [...h, { ...newRow(), key: 'SOAPAction', value: '""', enabled: true }])}
                >
                  + SOAPAction
                </button>
                <button
                  type="button"
                  className="ghost-button !min-h-[26px] !px-2 text-xs"
                  onClick={() => setHeaders((h) => [...h, newRow()])}
                >
                  <Plus size={13} aria-hidden="true" /> Header
                </button>
              </div>
            )}
          </div>

          {reqTab === 'Auth' ? (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <AuthEditor auth={auth} decryptError={false} onChange={setAuth} />
            </div>
          ) : reqTab === 'Headers' ? (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <KeyValueEditor
                noun="Header"
                rows={headers}
                focusRowId={null}
                onChange={setHeaders}
                emptyTitle="No headers"
                emptyHint="Add Content-Type or SOAPAction headers."
              />
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="editor-toolbar gap-2">
                <span>XML</span>
                <div className="flex items-center gap-1">
                  <button type="button" className="ghost-button !min-h-[24px] !px-2 text-xs" disabled={!body.length} onClick={() => openEditorSearch(reqEditorRef, false)} title={`Find (${isMac ? '⌘F' : 'Ctrl+F'})`}>
                    <Search size={12} aria-hidden="true" /> Find
                  </button>
                  <button type="button" className="ghost-button !min-h-[24px] !px-2 text-xs" disabled={!body.length} onClick={() => openEditorSearch(reqEditorRef, true)} title={`Replace (${isMac ? '⌘H' : 'Ctrl+H'})`}>
                    <Replace size={12} aria-hidden="true" /> Replace
                  </button>
                  <button type="button" className={`ghost-button !min-h-[24px] !px-2 text-xs ${wrapReq ? 'bg-white/10 text-white' : ''}`} aria-pressed={wrapReq} onClick={() => setWrapReq((w) => !w)}>
                    <WrapText size={12} aria-hidden="true" /> Wrap
                  </button>
                  <button type="button" className="ghost-button !min-h-[24px] !px-2 text-xs" disabled={!body.trim()} onClick={() => setBody((b) => formatXml(b))}>
                    <AlignLeft size={12} aria-hidden="true" /> Format
                  </button>
                </div>
              </div>
              <CodeMirror
                ref={reqEditorRef}
                value={body}
                onChange={setBody}
                extensions={reqExtensions}
                theme="dark"
                height="100%"
                className="cm-fill min-h-[220px] flex-1"
                aria-label="XML request body"
                basicSetup={{ lineNumbers: true, foldGutter: false, highlightActiveLine: false }}
              />
            </div>
          )}
        </section>

        {/* Response viewer */}
        <section aria-label="XML response" className="panel flex min-h-0 flex-col overflow-hidden">
          <div className="panel-heading flex h-10 shrink-0 items-center justify-between gap-2 px-3">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-300">Response</h2>
            {response && (
              <div className="flex items-center gap-1">
                <button type="button" className="ghost-button !min-h-[26px] !px-2 text-xs" onClick={() => openEditorSearch(resEditorRef, false)} aria-label="Find in XML response">
                  <Search size={13} aria-hidden="true" />
                </button>
                <button type="button" className={`ghost-button !min-h-[26px] !px-2 text-xs ${wrapRes ? 'bg-white/10 text-white' : ''}`} aria-pressed={wrapRes} onClick={() => setWrapRes((w) => !w)} aria-label="Wrap XML response">
                  <WrapText size={13} aria-hidden="true" />
                </button>
                <button type="button" className="ghost-button !min-h-[26px] !px-2 text-xs" onClick={() => setShowRawRes((r) => !r)}>
                  {showRawRes ? 'Pretty' : 'Raw'}
                </button>
                <button type="button" className="ghost-button !min-h-[26px] !px-2 text-xs" onClick={downloadXml} aria-label="Download XML response">
                  <Download size={13} aria-hidden="true" />
                </button>
                <button type="button" className="ghost-button !min-h-[26px] !px-2 text-xs" onClick={() => void copyResponse()} aria-label="Copy XML response">
                  {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                </button>
              </div>
            )}
          </div>
          {requestError ? (
            <p role="alert" className="m-3 rounded border border-rose-400/30 bg-rose-500/10 p-3 text-xs text-rose-100">{requestError}</p>
          ) : !response ? (
            <div className="grid flex-1 place-items-center p-6 text-xs text-slate-400">
              Send a GET or POST request to inspect the XML response here.
            </div>
          ) : (
            <>
              <div className="response-meta flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-xs">
                <span className={`rounded px-2 py-0.5 font-semibold ring-1 ${statusMeta(response.status).className}`}>
                  {response.status} {response.statusText}
                </span>
                <span className="text-slate-400">Time <span className="font-medium text-slate-100">{response.timeMs} ms</span></span>
                <span className="text-slate-400">Size <span className="font-medium text-slate-100">{formatSize(response.sizeBytes)}</span></span>
              </div>
              <CodeMirror
                ref={resEditorRef}
                value={displayedResBody}
                extensions={resExtensions}
                theme="dark"
                height="100%"
                className="cm-fill cm-readonly min-h-[220px] flex-1"
                aria-label="XML response body"
                editable={false}
                basicSetup={{ lineNumbers: true, foldGutter: false, highlightActiveLine: false }}
              />
            </>
          )}
        </section>
      </div>

      {/* WSDL operations modal */}
      <ModalFrame
        open={wsdlModalOpen && wsdlData !== null}
        role="dialog"
        labelledBy="wsdl-modal-title"
        onClose={() => setWsdlModalOpen(false)}
        initialFocusRef={wsdlCloseBtnRef}
        className="panel flex max-h-[min(80dvh,620px)] w-full max-w-2xl flex-col overflow-hidden shadow-2xl"
      >
        <header className="panel-heading flex h-12 shrink-0 items-center justify-between gap-2 px-4">
          <h2 id="wsdl-modal-title" className="font-semibold text-slate-100">
            WSDL Operations (SOAP {wsdlData?.soapVersion})
          </h2>
          <button ref={wsdlCloseBtnRef} type="button" aria-label="Close WSDL operations" onClick={() => setWsdlModalOpen(false)} className="icon-button">
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4 text-xs">
          {wsdlData && (
            <>
              <p className="break-all text-slate-400">
                Service: <span className="font-mono text-slate-200">{wsdlData.serviceUrl}</span>
              </p>
              <ul className="space-y-2">
                {wsdlData.operations.map((op) => (
                  <li key={op.name} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-[var(--surface-inset)] p-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-slate-100">{op.name}</p>
                      {op.soapAction && <p className="truncate font-mono text-[11px] text-slate-400">SOAPAction: {op.soapAction}</p>}
                    </div>
                    <button type="button" onClick={() => importOperation(op)} className="send-button inline-flex min-h-[30px] items-center rounded-md px-3 text-xs font-semibold text-white">
                      Import
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </ModalFrame>
    </main>
  );
}
