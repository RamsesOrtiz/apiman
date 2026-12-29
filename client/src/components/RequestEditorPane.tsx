import { useMemo, useState, type RefObject } from 'react';
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { json } from '@codemirror/lang-json';
import { AlignLeft, Braces, ListFilter, LockKeyhole, Plus, Replace, Rows3, Search, WrapText } from 'lucide-react';
import type { KeyValueRow, ProxyAuthConfig, RequestTab, WorkView } from '../types';
import { editorSearchExtension, lineWrappingExtension, openEditorSearch } from '../utils/editorSearch';
import { isMac } from '../utils/http';
import { templateVarExtension } from '../utils/templateHighlight';
import { AuthEditor } from './AuthEditor';
import { KeyValueEditor, TabList } from './ui';
import { useTheme } from '../theme';

const BASE_BODY_EXTENSIONS = [json(), templateVarExtension, editorSearchExtension];
const WRAPPED_BODY_EXTENSIONS = [json(), templateVarExtension, editorSearchExtension, lineWrappingExtension];
const CLEAR_LABELS: Record<RequestTab, string> = { Params: 'parameters', Auth: 'auth', Headers: 'headers', Body: 'body' };

/** Request options panel: Params, Auth, Headers, and the JSON body editor. */
export function RequestEditorPane({
  workView,
  requestTab,
  onRequestTabChange,
  params,
  onParamsChange,
  headers,
  onHeadersChange,
  focusRowId,
  onAddRow,
  auth,
  authDecryptError,
  onAuthChange,
  requestBody,
  bodyFormatError,
  bodyEditorRef,
  onBodyChange,
  onBeautify,
  onClearTab,
}: {
  workView: WorkView;
  requestTab: RequestTab;
  onRequestTabChange: (tab: RequestTab) => void;
  params: KeyValueRow[];
  onParamsChange: (rows: KeyValueRow[]) => void;
  headers: KeyValueRow[];
  onHeadersChange: (rows: KeyValueRow[]) => void;
  focusRowId: string | null;
  onAddRow: (tab: 'Params' | 'Headers') => void;
  auth: ProxyAuthConfig;
  authDecryptError: boolean;
  onAuthChange: (next: ProxyAuthConfig) => void;
  requestBody: string;
  bodyFormatError: string;
  bodyEditorRef: RefObject<ReactCodeMirrorRef | null>;
  onBodyChange: (value: string) => void;
  onBeautify: () => void;
  onClearTab: (tab: RequestTab) => void;
}) {
  const { theme } = useTheme();
  const [wrapLines, setWrapLines] = useState(false);
  const bodyExtensions = useMemo(
    () => (wrapLines ? WRAPPED_BODY_EXTENSIONS : BASE_BODY_EXTENSIONS),
    [wrapLines],
  );
  const enabledParamCount = params.filter((row) => row.enabled && row.key.trim()).length;
  const enabledHeaderCount = headers.filter((row) => row.enabled && row.key.trim()).length;
  const footerText = requestTab === 'Body'
    ? `${new Blob([requestBody]).size} bytes`
    : requestTab === 'Auth'
      ? 'Credentials are encrypted when saved'
      : 'Enabled rows are applied when you send';

  return (
    <section aria-label="Request editor" className={`panel min-h-0 min-w-0 flex-col overflow-hidden ${workView === 'Request' ? 'flex' : 'hidden'} lg:flex`}>
      <div className="panel-heading flex h-11 shrink-0 items-center justify-between gap-2 pl-1 pr-2">
        <TabList<RequestTab>
          label="Request options"
          idPrefix="request"
          active={requestTab}
          onChange={onRequestTabChange}
          tabs={[
            { id: 'Params', label: 'Params', icon: <ListFilter size={16} />, count: enabledParamCount },
            { id: 'Auth', label: 'Auth', icon: <LockKeyhole size={16} />, count: auth.type !== 'none' ? 1 : 0 },
            { id: 'Headers', label: 'Headers', icon: <Rows3 size={16} />, count: enabledHeaderCount },
            { id: 'Body', label: 'Body', icon: <Braces size={16} /> },
          ]}
        />
        {(requestTab === 'Params' || requestTab === 'Headers') && (
          <button type="button" className="ghost-button" onClick={() => onAddRow(requestTab)}>
            <Plus size={16} aria-hidden="true" />
            {requestTab === 'Params' ? 'Add parameter' : 'Add header'}
          </button>
        )}
      </div>
      <div role="tabpanel" id={`request-panel-${requestTab}`} aria-labelledby={`request-tab-${requestTab}`} className={`min-h-0 flex-1 ${requestTab === 'Body' ? 'flex flex-col' : 'overflow-y-auto'}`}>
        {requestTab === 'Auth' ? (
          <AuthEditor auth={auth} decryptError={authDecryptError} onChange={onAuthChange} />
        ) : requestTab === 'Body' ? (
          <>
            <div className="editor-toolbar gap-2">
              <span><Braces size={14} aria-hidden="true" /> JSON</span>
              <div className="flex min-w-0 items-center gap-1">
                <span role="status" className="min-w-0 truncate text-amber-200" title={bodyFormatError}>{requestBody.trim() ? bodyFormatError : ''}</span>
                <button type="button" className="ghost-button !min-h-[26px] !px-2 !text-xs" onClick={() => openEditorSearch(bodyEditorRef, false)} disabled={!requestBody.length} aria-label="Find in request body" aria-keyshortcuts="Control+F Meta+F" title={`Find (${isMac ? '⌘F' : 'Ctrl+F'})`}>
                  <Search size={13} aria-hidden="true" /> <span className="hidden sm:inline">Find</span>
                </button>
                <button type="button" className="ghost-button !min-h-[26px] !px-2 !text-xs" onClick={() => openEditorSearch(bodyEditorRef, true)} disabled={!requestBody.length} aria-label="Replace in request body" aria-keyshortcuts="Control+H Meta+H" title={`Replace (${isMac ? '⌘H' : 'Ctrl+H'})`}>
                  <Replace size={13} aria-hidden="true" /> <span className="hidden sm:inline">Replace</span>
                </button>
                <button type="button" className={`ghost-button !min-h-[26px] !px-2 !text-xs ${wrapLines ? 'bg-white/10 text-white' : ''}`} aria-pressed={wrapLines} onClick={() => setWrapLines((current) => !current)} title="Toggle line wrapping">
                  <WrapText size={13} aria-hidden="true" /> <span className="hidden sm:inline">Wrap</span>
                </button>
                <button type="button" className="ghost-button !min-h-[26px] !px-2 !text-xs" onClick={onBeautify} disabled={!requestBody.trim()} aria-keyshortcuts="Shift+Alt+F" title={`Format the JSON body (${isMac ? '⇧⌥F' : 'Shift+Alt+F'})`}>
                  <AlignLeft size={14} aria-hidden="true" /> Format
                </button>
              </div>
            </div>
            <div className="min-h-[140px] flex-1">
              <CodeMirror
                ref={bodyEditorRef}
                value={requestBody}
                onChange={onBodyChange}
                extensions={bodyExtensions}
                theme={theme}
                height="100%"
                className="cm-fill"
                aria-label="Request body"
                placeholder={'{\n  "key": "value"\n}'}
                basicSetup={{ lineNumbers: true, foldGutter: false, highlightActiveLine: false }}
              />
            </div>
          </>
        ) : (
          <KeyValueEditor
            noun={requestTab === 'Params' ? 'Parameter' : 'Header'}
            rows={requestTab === 'Params' ? params : headers}
            focusRowId={focusRowId}
            onChange={(rows) => requestTab === 'Params' ? onParamsChange(rows) : onHeadersChange(rows)}
            emptyTitle={requestTab === 'Params' ? 'No query parameters' : 'No headers'}
            emptyHint={requestTab === 'Params' ? 'Use “Add parameter” to append values to the request URL.' : 'Use “Add header” to send headers such as Content-Type.'}
          />
        )}
      </div>
      <div className="panel-footer flex shrink-0 items-center justify-between gap-3 px-3 text-xs text-slate-400">
        <span className="truncate">{footerText}</span>
        <button type="button" className="text-button" onClick={() => onClearTab(requestTab)}>
          Clear {CLEAR_LABELS[requestTab]}
        </button>
      </div>
    </section>
  );
}
