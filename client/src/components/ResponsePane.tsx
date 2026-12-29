import { useMemo, useRef, useState } from 'react';
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { json } from '@codemirror/lang-json';
import {
  Braces,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  GitCompareArrows,
  Rows3,
  Search,
  Send,
  WrapText,
  X,
} from 'lucide-react';
import type { ProxyResponse, ResponseTab, WorkView } from '../types';
import { editorSearchExtension, isJsonPayload, lineWrappingExtension, openEditorSearch } from '../utils/editorSearch';
import { formatSize, isMac, statusMeta } from '../utils/http';
import { IconButton, TabList } from './ui';
import { useTheme } from '../theme';

const JSON_SEARCH_EXT = [json(), editorSearchExtension];
const JSON_SEARCH_WRAP_EXT = [json(), editorSearchExtension, lineWrappingExtension];
const TEXT_SEARCH_EXT = [editorSearchExtension];
const TEXT_SEARCH_WRAP_EXT = [editorSearchExtension, lineWrappingExtension];

function ResponseMeta({
  response,
  assertionsExpanded,
  onToggleAssertions,
}: {
  response: ProxyResponse;
  assertionsExpanded: boolean;
  onToggleAssertions: () => void;
}) {
  const meta = statusMeta(response.status);
  const contentType = response.headers['content-type']?.split(';')[0];
  const assertResults = response.assertions ?? [];
  const passedCount = assertResults.filter((a) => a.passed).length;
  const allPassed = assertResults.length > 0 && passedCount === assertResults.length;
  return (
    <div className="response-meta flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1.5 px-3 py-2 text-sm">
      <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-semibold ring-1 ${meta.className}`}>
        {response.status} {response.statusText}
        <span className="sr-only">({meta.label})</span>
      </span>
      {assertResults.length > 0 && (
        <button
          type="button"
          aria-expanded={assertionsExpanded}
          aria-controls="response-assertions-list"
          onClick={onToggleAssertions}
          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold ring-1 transition hover:brightness-110 ${
            allPassed
              ? 'bg-emerald-500/15 text-emerald-200 ring-emerald-400/30'
              : 'bg-rose-500/15 text-rose-200 ring-rose-400/30'
          }`}
          title={assertionsExpanded ? 'Collapse assertion results' : 'Expand assertion results'}
        >
          {assertionsExpanded ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}
          {passedCount}/{assertResults.length} assert
        </button>
      )}
      <span className="text-slate-400">Time <span className="font-medium text-slate-100">{response.timeMs} ms</span></span>
      <span className="text-slate-400">Size <span className="font-medium text-slate-100">{formatSize(response.sizeBytes)}</span></span>
      {contentType && <span className="min-w-0 truncate text-slate-400">Type <span className="font-medium text-slate-100">{contentType}</span></span>}
    </div>
  );
}

export function ResponsePane({
  workView,
  busy,
  response,
  responseTab,
  responseBody,
  requestError,
  copied,
  selectedHistoryTruncated,
  onTabChange,
  onCompare,
  onOpenSnapshots,
  onDownload,
  onCopy,
  onClear,
}: {
  workView: WorkView;
  busy: boolean;
  response: ProxyResponse | null;
  responseTab: ResponseTab;
  responseBody: string;
  requestError: string;
  copied: boolean;
  selectedHistoryTruncated: boolean;
  onTabChange: (tab: ResponseTab) => void;
  onCompare: () => void;
  onOpenSnapshots?: () => void;
  onDownload: () => void;
  onCopy: () => void;
  onClear: () => void;
}) {
  const { theme } = useTheme();
  const editorRef = useRef<ReactCodeMirrorRef | null>(null);
  const [wrapLines, setWrapLines] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const [assertionsExpanded, setAssertionsExpanded] = useState(false);

  const isJson = useMemo(
    () => (response ? isJsonPayload(response.body, response.headers['content-type']) : false),
    [response],
  );
  const displayedBody = showRaw && response ? response.body : responseBody;
  const extensions = useMemo(() => {
    if (isJson) return wrapLines ? JSON_SEARCH_WRAP_EXT : JSON_SEARCH_EXT;
    return wrapLines ? TEXT_SEARCH_WRAP_EXT : TEXT_SEARCH_EXT;
  }, [isJson, wrapLines]);

  return (
    <section aria-label="Response" aria-busy={busy} className={`panel min-h-0 min-w-0 flex-col overflow-hidden ${workView === 'Response' ? 'flex' : 'hidden'} lg:flex`}>
      <div className="panel-heading flex h-11 shrink-0 items-center justify-between gap-2 pl-1 pr-2">
        {response ? (
          <TabList<ResponseTab>
            label="Response views"
            idPrefix="response"
            active={responseTab}
            onChange={onTabChange}
            tabs={[
              { id: 'Body', label: 'Body', icon: <Braces size={16} /> },
              { id: 'Headers', label: 'Headers', icon: <Rows3 size={16} />, count: Object.keys(response.headers).length },
            ]}
          />
        ) : (
          <h2 className="px-2 text-sm font-medium text-slate-200">Response</h2>
        )}
        {(response || requestError) && (
          <div className="flex items-center gap-1">
            {response && responseTab === 'Body' && (
              <>
                <button type="button" onClick={() => openEditorSearch(editorRef, false)} disabled={!displayedBody.length} className="ghost-button !px-2" aria-label="Find in response body" aria-keyshortcuts="Control+F Meta+F" title={`Find (${isMac ? '⌘F' : 'Ctrl+F'})`}>
                  <Search size={15} aria-hidden="true" />
                  <span className="hidden xl:inline">Find</span>
                </button>
                <button type="button" aria-pressed={wrapLines} onClick={() => setWrapLines((current) => !current)} className={`ghost-button !px-2 ${wrapLines ? 'bg-white/10 text-white' : ''}`} aria-label="Toggle response word wrap" title="Toggle word wrap">
                  <WrapText size={15} aria-hidden="true" />
                  <span className="hidden xl:inline">Wrap</span>
                </button>
                {isJson && (
                  <button type="button" aria-pressed={showRaw} onClick={() => setShowRaw((current) => !current)} className="ghost-button !px-2" aria-label={showRaw ? 'Show pretty response' : 'Show raw response'} title={showRaw ? 'Switch to pretty-printed JSON' : 'Switch to raw response body'}>
                    {showRaw ? 'Pretty' : 'Raw'}
                  </button>
                )}
                <button type="button" onClick={onCompare} className="ghost-button !px-2" aria-label="Compare response body" title="Compare response body">
                  <GitCompareArrows size={16} aria-hidden="true" />
                  <span className="hidden xl:inline">Compare</span>
                </button>
                {onOpenSnapshots && (
                  <button type="button" onClick={onOpenSnapshots} className="ghost-button !px-2" aria-label="Response snapshots" title="Save or diff against baseline snapshots">
                    <Camera size={15} aria-hidden="true" />
                    <span className="hidden 2xl:inline">Snapshots</span>
                  </button>
                )}
                <button type="button" onClick={onDownload} className="ghost-button !px-2" aria-label="Download response body" title="Download response body">
                  <Download size={16} aria-hidden="true" />
                  <span className="hidden xl:inline">Download</span>
                </button>
                <button type="button" onClick={onCopy} className="ghost-button !px-2" aria-label="Copy response body" title="Copy response body">
                  {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
                  <span className="hidden xl:inline">{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </>
            )}
            <IconButton label="Clear response" onClick={onClear}>
              <X size={16} />
            </IconButton>
          </div>
        )}
      </div>
      <span className="sr-only" aria-live="polite">{copied ? 'Response copied to clipboard' : ''}</span>

      {requestError ? (
        <div role="alert" className="m-3 rounded-lg border border-rose-400/30 bg-rose-500/10 p-4">
          <div className="flex items-center gap-2 text-sm font-medium text-rose-100"><X size={16} aria-hidden="true" /> Request failed</div>
          <p className="mt-2 break-words text-sm leading-6 text-rose-100/85">{requestError}</p>
        </div>
      ) : busy ? (
        <div className="grid flex-1 place-items-center p-6 text-center text-sm text-slate-300">
          <div className="flex items-center gap-2.5"><span className="spinner" aria-hidden="true" /> Sending request through the local proxy…</div>
        </div>
      ) : response ? (
        <>
          <ResponseMeta
            response={response}
            assertionsExpanded={assertionsExpanded}
            onToggleAssertions={() => setAssertionsExpanded((current) => !current)}
          />
          {assertionsExpanded && response.assertions && response.assertions.length > 0 && (
            <ul
              id="response-assertions-list"
              aria-label="Assertion results"
              className="max-h-[160px] shrink-0 space-y-1 overflow-y-auto border-b border-white/10 bg-[var(--surface-inset)] px-3 py-2"
            >
              {response.assertions.map((a) => (
                <li
                  key={a.id}
                  className={`rounded border px-2 py-1 font-mono text-[11px] ${
                    a.passed
                      ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200'
                      : 'border-rose-400/30 bg-rose-500/10 text-rose-200'
                  }`}
                >
                  {a.message}
                </li>
              ))}
            </ul>
          )}
          {responseTab === 'Body' ? (
            <div role="tabpanel" id="response-panel-Body" aria-labelledby="response-tab-Body" className="flex min-h-0 flex-1 flex-col">
              {selectedHistoryTruncated && <p role="status" className="border-b border-amber-300/20 bg-amber-400/10 px-3 py-2 text-xs text-amber-100">Response body truncated in history.</p>}
              <CodeMirror
                ref={editorRef}
                value={displayedBody}
                extensions={extensions}
                theme={theme}
                height="100%"
                className="cm-fill cm-readonly"
                aria-label="Response body"
                editable={false}
                basicSetup={{ lineNumbers: true, foldGutter: false, highlightActiveLine: false }}
              />
            </div>
          ) : (
            <div role="tabpanel" id="response-panel-Headers" aria-labelledby="response-tab-Headers" className="min-h-0 flex-1 overflow-y-auto px-3 py-1">
              <dl>
                {Object.entries(response.headers).map(([key, value]) => (
                  <div key={key} className="header-result grid gap-x-4 gap-y-0.5 py-2 text-sm sm:grid-cols-[minmax(120px,0.7fr)_minmax(0,1.3fr)]">
                    <dt className="break-all font-mono text-slate-400">{key}</dt>
                    <dd className="break-all font-mono text-slate-200">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </>
      ) : (
        <div className="grid flex-1 place-items-center p-6 text-center">
          <div>
            <div className="empty-icon mx-auto mb-3 grid h-11 w-11 place-items-center rounded-xl"><Send size={20} aria-hidden="true" /></div>
            <h3 className="text-sm font-medium text-slate-200">No response yet</h3>
            <p className="mx-auto mt-1.5 max-w-[300px] text-sm leading-6 text-slate-400">
              Send a request to see its status, time, size, headers, and body here.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
