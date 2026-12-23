import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { json } from '@codemirror/lang-json';
import { isolateHistory } from '@codemirror/commands';
import {
  ArrowDown,
  ArrowUp,
  Braces,
  Check,
  AlignLeft,
  ChevronDown,
  Clock3,
  Copy,
  Download,
  FilePlus2,
  GitCompareArrows,
  GripVertical,
  Info,
  ListFilter,
  LockKeyhole,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Rows3,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmModal, PromptModal } from './components/Modal';
import { ChangePasswordDialog } from './components/ChangePasswordDialog';
import { ExportHistoryModal } from './components/ExportHistoryModal';
import { AuditLogDialog } from './components/AuditLogDialog';
import { CompareView } from './components/CompareView';

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';
type RequestTab = 'Params' | 'Headers' | 'Body';
type ResponseTab = 'Body' | 'Headers';
type WorkView = 'Request' | 'Response';

interface KeyValueRow {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
}

interface ProxyResponse {
  status: number;
  statusText: string;
  timeMs: number;
  sizeBytes: number;
  headers: Record<string, string>;
  body: string;
}

interface HistoryItem {
  id: string;
  method: HttpMethod;
  url: string;
  status: number;
  timeMs: number;
  response?: ProxyResponse;
  headers?: KeyValueRow[];
  body?: string;
  allowPrivateNetwork?: boolean;
  responseBodyTruncated?: boolean;
}

interface SavedSummary { id: string; name: string; method: HttpMethod; url: string; collectionId: string | null; sortOrder: number }
interface SavedCollection { id: string; name: string; sortOrder: number }
type RailTab = 'History' | 'Saved';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readProxyResponse(value: unknown): ProxyResponse {
  if (!isRecord(value)) {
    throw new Error('The proxy returned an invalid response.');
  }

  const headers: Record<string, string> = {};
  if (isRecord(value.headers)) {
    for (const [name, headerValue] of Object.entries(value.headers)) {
      if (typeof headerValue === 'string') headers[name] = headerValue;
    }
  }

  return {
    status: typeof value.status === 'number' ? value.status : 0,
    statusText: typeof value.statusText === 'string' ? value.statusText : '',
    timeMs: typeof value.timeMs === 'number' ? value.timeMs : 0,
    sizeBytes: typeof value.sizeBytes === 'number' ? value.sizeBytes : 0,
    headers,
    // Keep the upstream response body separate from proxy metadata.
    body: typeof value.body === 'string'
      ? value.body
      : value.body == null
        ? ''
        : JSON.stringify(value.body, null, 2),
  };
}

const methods: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const methodStyles: Record<HttpMethod, string> = {
  GET: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  POST: 'bg-sky-500/15 text-sky-300 ring-sky-400/25',
  PUT: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
  PATCH: 'bg-violet-500/15 text-violet-300 ring-violet-400/25',
  DELETE: 'bg-rose-500/15 text-rose-300 ring-rose-400/25',
  HEAD: 'bg-slate-500/20 text-slate-200 ring-slate-400/25',
  OPTIONS: 'bg-indigo-500/15 text-indigo-300 ring-indigo-400/25',
};

const DEFAULT_URL = 'https://httpbin.org/get';
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);
const sendShortcutLabel = isMac ? '⌘ ↵' : 'Ctrl ↵';

function newRow(): KeyValueRow {
  return { id: crypto.randomUUID(), key: '', value: '', enabled: true };
}

function defaultHeaders(): KeyValueRow[] {
  return [{ id: crypto.randomUUID(), key: 'Accept', value: 'application/json', enabled: true }];
}

function buildRequestFingerprint(values: {
  method: HttpMethod;
  url: string;
  headers: KeyValueRow[];
  body: string;
  allowPrivateNetwork: boolean;
}): string {
  return JSON.stringify([
    values.method,
    values.url,
    values.headers.map((row) => [row.key, row.value, row.enabled]),
    values.body,
    values.allowPrivateNetwork,
  ]);
}

const DEFAULT_REQUEST_SNAPSHOT = buildRequestFingerprint({
  method: 'GET',
  url: DEFAULT_URL,
  headers: defaultHeaders(),
  body: '',
  allowPrivateNetwork: false,
});

function prettyBody(body: string): string {
  try {
    return JSON.stringify(JSON.parse(body) as unknown, null, 2);
  } catch {
    return body;
  }
}

function formatSize(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
}

function statusMeta(status: number): { label: string; className: string } {
  if (status >= 500) return { label: 'Server error', className: 'text-rose-200 bg-rose-500/15 ring-rose-400/30' };
  if (status >= 400) return { label: 'Client error', className: 'text-amber-200 bg-amber-500/15 ring-amber-400/30' };
  if (status >= 300) return { label: 'Redirect', className: 'text-sky-200 bg-sky-500/15 ring-sky-400/30' };
  if (status >= 200) return { label: 'Success', className: 'text-emerald-200 bg-emerald-500/15 ring-emerald-400/30' };
  return { label: 'Informational', className: 'text-slate-200 bg-slate-500/20 ring-slate-400/30' };
}

function splitUrl(value: string): { host: string; path: string } {
  try {
    const parsed = new URL(value);
    return { host: parsed.host, path: `${parsed.pathname}${parsed.search}` || '/' };
  } catch {
    return { host: '', path: value };
  }
}

/** Splits a possibly incomplete URL into base, query string (without `?`), and hash (with `#`). */
function splitQuery(value: string): { base: string; query: string; hash: string } {
  const hashIndex = value.indexOf('#');
  const hash = hashIndex >= 0 ? value.slice(hashIndex) : '';
  const beforeHash = hashIndex >= 0 ? value.slice(0, hashIndex) : value;
  const queryIndex = beforeHash.indexOf('?');
  return queryIndex >= 0
    ? { base: beforeHash.slice(0, queryIndex), query: beforeHash.slice(queryIndex + 1), hash }
    : { base: beforeHash, query: '', hash };
}

/**
 * Derives Params rows from the URL's query string. The URL holds the enabled
 * params; disabled rows and blank rows being edited exist only in the table, so
 * they are kept. Row ids are reused by position to keep focus stable while typing.
 */
function paramsFromUrl(value: string, current: KeyValueRow[]): KeyValueRow[] {
  const { query } = splitQuery(value);
  const enabledCurrent = current.filter((row) => row.enabled && row.key.trim());
  const fromUrl = query
    ? Array.from(new URLSearchParams(query), ([key, rowValue], index) => ({
        id: enabledCurrent[index]?.id ?? crypto.randomUUID(),
        key,
        value: rowValue,
        enabled: true,
      }))
    : [];
  const tableOnly = current.filter((row) => !row.enabled || !row.key.trim());
  return [...fromUrl, ...tableOnly];
}

/** Rewrites the URL's query string from the enabled Params rows, preserving the base and hash. */
function urlWithParams(value: string, rows: KeyValueRow[]): string {
  const { base, hash } = splitQuery(value);
  const search = new URLSearchParams();
  for (const row of rows) {
    if (row.enabled && row.key.trim()) search.append(row.key, row.value);
  }
  const query = search.toString();
  return `${base}${query ? `?${query}` : ''}${hash}`;
}

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}

function App() {
  const [method, setMethod] = useState<HttpMethod>('GET');
  const [url, setUrl] = useState(DEFAULT_URL);
  const [requestTab, setRequestTab] = useState<RequestTab>('Params');
  const [responseTab, setResponseTab] = useState<ResponseTab>('Body');
  const [params, setParams] = useState<KeyValueRow[]>([]);
  const [headers, setHeaders] = useState<KeyValueRow[]>(defaultHeaders);
  const [requestBody, setRequestBody] = useState('');
  const [bodyFormatError, setBodyFormatError] = useState('');
  const [focusRowId, setFocusRowId] = useState<string | null>(null);
  const [allowPrivateNetwork, setAllowPrivateNetwork] = useState(false);
  const [busy, setBusy] = useState(false);
  const [response, setResponse] = useState<ProxyResponse | null>(null);
  const [requestError, setRequestError] = useState('');
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [railTab, setRailTab] = useState<RailTab>('History');
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [savedRequests, setSavedRequests] = useState<SavedSummary[]>([]);
  const [collections, setCollections] = useState<SavedCollection[]>([]);
  const [loadedSavedRequestId, setLoadedSavedRequestId] = useState<string | null>(null);
  const [loadedSavedName, setLoadedSavedName] = useState('');
  const [loadedSavedSnapshot, setLoadedSavedSnapshot] = useState('');
  const [saveBusy, setSaveBusy] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<'admin' | 'user'>('user');
  const [usersDialogOpen, setUsersDialogOpen] = useState(false);
  const [auditDialogOpen, setAuditDialogOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [exportHistoryOpen, setExportHistoryOpen] = useState(false);
  const [selectedHistoryId, setSelectedHistoryId] = useState<string | null>(null);
  const [selectedHistoryTruncated, setSelectedHistoryTruncated] = useState(false);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [displayName, setDisplayName] = useState('User');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [rateLimitedUsername, setRateLimitedUsername] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState(false);
  const [historyRailOpen, setHistoryRailOpen] = useState(true);
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  const [workView, setWorkView] = useState<WorkView>('Request');
  const [pageView, setPageView] = useState<'workbench' | 'compare'>('workbench');
  const [compareIncomingLeft, setCompareIncomingLeft] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    tone?: 'danger' | 'default';
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [promptDialog, setPromptDialog] = useState<{
    title: string;
    label: string;
    initialValue?: string;
    placeholder?: string;
    maxLength?: number;
    submitLabel: string;
    onSubmit: (value: string) => Promise<void>;
  } | null>(null);
  const [promptBusy, setPromptBusy] = useState(false);

  const isWide = useMediaQuery('(min-width: 1280px)');
  const urlInputRef = useRef<HTMLInputElement>(null);
  const sendRef = useRef<() => void>(() => undefined);
  const beautifyRef = useRef<() => void>(() => undefined);
  const saveRef = useRef<() => void>(() => undefined);
  const bodyEditorRef = useRef<ReactCodeMirrorRef>(null);

  useEffect(() => {
    let active = true;
    void fetch('/api/auth/session', { cache: 'no-store' })
      .then(async (result) => {
        if (!result.ok) throw new Error('Could not check the sign-in session.');
        const payload = (await result.json()) as { authenticated?: boolean; displayName?: string; user?: { id?: string; role?: string } };
        if (active) {
          setAuthenticated(payload.authenticated === true);
          if (payload.authenticated === true && payload.displayName) setDisplayName(payload.displayName);
          if (payload.authenticated === true) {
            setCurrentUserId(typeof payload.user?.id === 'string' ? payload.user.id : null);
            setUserRole(payload.user?.role === 'admin' ? 'admin' : 'user');
            void loadHistory();
            void loadSavedData();
          }
        }
      })
      .catch(() => {
        if (active) setAuthenticated(false);
      })
      .finally(() => {
        if (active) setSessionChecked(true);
      });
    return () => { active = false; };
  }, []);

  // Ctrl/⌘+Enter sends from anywhere in the workbench, including the body editor.
  // Capture phase so CodeMirror's own Mod-Enter binding does not also insert a line.
  useEffect(() => {
    if (!authenticated) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        sendRef.current();
      } else if (event.code === 'KeyF' && event.shiftKey && event.altKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        event.stopPropagation();
        beautifyRef.current();
      } else if (event.code === 'KeyS' && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        saveRef.current();
      } else if (event.key === 'Escape') {
        setHistoryDrawerOpen(false);
        setAccountMenuOpen(false);
        setUsersDialogOpen(false);
        setAuditDialogOpen(false);
        setChangePasswordOpen(false);
        setExportHistoryOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [authenticated]);

  const filteredHistory = useMemo(() => {
    const term = query.trim().toLowerCase();
    return term
      ? history.filter((item) => `${item.method} ${item.url}`.toLowerCase().includes(term))
      : history;
  }, [history, query]);

  /** URL bar edits: the query string becomes the enabled Params rows. */
  function changeUrl(value: string) {
    setUrl(value);
    setParams((rows) => paramsFromUrl(value, rows));
  }

  /** Params table edits: enabled rows are written back into the URL's query string. */
  function changeParams(rows: KeyValueRow[]) {
    setParams(rows);
    setUrl((current) => urlWithParams(current, rows));
  }

  function replaceRequestBody(value: string) {
    setRequestBody(value);
    const view = bodyEditorRef.current?.view;
    if (view && view.state.doc.toString() !== value) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } });
  }

  function beautifyBody() {
    if (!requestBody.trim()) return;
    try {
      const formatted = JSON.stringify(JSON.parse(requestBody) as unknown, null, 2);
      const view = bodyEditorRef.current?.view;
      if (view) {
        // Dispatch to the editor directly: react-codemirror defers external `value`
        // updates while the user is typing, and this keeps the change undoable.
        // The editor's onChange then syncs `requestBody`.
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: formatted },
          annotations: isolateHistory.of('full'), // always its own undo step
        });
      } else {
        setRequestBody(formatted);
      }
      setBodyFormatError('');
    } catch (error) {
      setBodyFormatError(`Invalid JSON: ${error instanceof Error ? error.message : 'could not parse body'}`);
    }
  }

  async function loadHistory() {
    try {
      const result = await fetch('/api/history?limit=100', { cache: 'no-store', headers: { 'X-Apiman-Client': 'local-ui' } });
      if (!result.ok) return;
      const rows = await result.json() as Array<{ id: string; method: HttpMethod; url: string; responseStatus: number; responseTimeMs: number }>;
      setHistory(rows.map((row) => ({ id: row.id, method: row.method, url: row.url, status: row.responseStatus, timeMs: row.responseTimeMs })));
    } catch { /* History remains available after the next successful load. */ }
  }

  async function loadSavedData() {
    try {
      const response = await fetch('/api/workspaces', { cache: 'no-store', headers: { 'X-Apiman-Client': 'local-ui' } });
      if (!response.ok) return;
      const rows = await response.json() as Array<{ id: string; isDefault: number | boolean }>;
      const workspace = rows.find((row) => row.isDefault === 1 || row.isDefault === true) ?? rows[0];
      if (!workspace) return;
      setWorkspaceId(workspace.id);
      const treeResponse = await fetch(`/api/workspaces/${encodeURIComponent(workspace.id)}/tree`, { cache: 'no-store', headers: { 'X-Apiman-Client': 'local-ui' } });
      if (!treeResponse.ok) return;
      const tree = await treeResponse.json() as { collections?: SavedCollection[]; requests?: SavedSummary[] };
      setCollections(tree.collections ?? []);
      setSavedRequests(tree.requests ?? []);
    } catch { /* Saved requests will load on the next sign-in. */ }
  }

  function requestFingerprint(values = { method, url, headers, body: requestBody, allowPrivateNetwork }) {
    return buildRequestFingerprint(values);
  }

  const currentSnapshot = requestFingerprint();
  const hasRequestUrl = url.trim().length > 0;
  const hasUnsavedChanges = loadedSavedRequestId !== null && loadedSavedSnapshot !== currentSnapshot;
  const isUntouchedNewRequest = loadedSavedRequestId === null && selectedHistoryId === null && currentSnapshot === DEFAULT_REQUEST_SNAPSHOT;
  const canSave = loadedSavedRequestId !== null
    ? hasUnsavedChanges && hasRequestUrl && !saveBusy
    : hasRequestUrl && !isUntouchedNewRequest && !saveBusy;
  const saveButtonTitle = saveBusy
    ? 'Saving request…'
    : loadedSavedRequestId !== null
      ? !hasRequestUrl
        ? 'Enter a request URL to update'
        : hasUnsavedChanges
          ? `Update request (${isMac ? '⌘' : 'Ctrl'}+S)`
          : 'No unsaved changes'
      : canSave
        ? `Save request (${isMac ? '⌘' : 'Ctrl'}+S)`
        : 'Enter or modify a request to save';

  async function restoreSavedRequest(id: string) {
    try {
      const result = await fetch(`/api/requests/${encodeURIComponent(id)}`, { cache: 'no-store', headers: { 'X-Apiman-Client': 'local-ui' } });
      const payload = await result.json() as Record<string, unknown>;
      if (!result.ok || !Array.isArray(payload.headers) || typeof payload.method !== 'string' || typeof payload.url !== 'string') throw new Error('Could not load this saved request.');
      const restoredHeaders = payload.headers.flatMap((value) => isRecord(value) && typeof value.key === 'string' && typeof value.value === 'string' && typeof value.enabled === 'boolean' ? [{ id: crypto.randomUUID(), key: value.key, value: value.value, enabled: value.enabled }] : []);
      const nextMethod = payload.method as HttpMethod;
      const nextBody = typeof payload.body === 'string' ? payload.body : '';
      const nextPrivate = payload.allowPrivateNetwork === 1 || payload.allowPrivateNetwork === true;
      setMethod(nextMethod); setUrl(payload.url); setParams(paramsFromUrl(payload.url, [])); setHeaders(restoredHeaders);
      replaceRequestBody(nextBody); setAllowPrivateNetwork(nextPrivate); setResponse(null); setRequestError('');
      setLoadedSavedRequestId(id); setLoadedSavedName(typeof payload.name === 'string' ? payload.name : '');
      setLoadedSavedSnapshot(requestFingerprint({ method: nextMethod, url: payload.url, headers: restoredHeaders, body: nextBody, allowPrivateNetwork: nextPrivate }));
      setSelectedHistoryId(null); setWorkView('Request'); setHistoryDrawerOpen(false);
    } catch (error) { setRequestError(error instanceof Error ? error.message : 'Could not load this saved request.'); }
  }

  async function saveRequest() {
    if (!canSave) return;
    if (!workspaceId) { setRequestError('Saved requests are not ready yet.'); return; }
    let requestName = loadedSavedName;
    if (!loadedSavedRequestId || !requestName) {
      try { const target = new URL(url); requestName = `${method} ${target.host}${target.pathname}`.slice(0, 160); }
      catch { requestName = `${method} request`; }
    }
    const payload = { name: requestName, method, url, headers, body: requestBody, allowPrivateNetwork };
    setSaveBusy(true);
    try {
      const result = loadedSavedRequestId
        ? await fetch(`/api/requests/${encodeURIComponent(loadedSavedRequestId)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' }, body: JSON.stringify(payload) })
        : await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/requests`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' }, body: JSON.stringify(payload) });
      if (!result.ok) throw new Error('Could not save this request.');
      if (!loadedSavedRequestId) {
        const response = await result.json() as { id: string };
        setLoadedSavedRequestId(response.id);
      }
      setLoadedSavedName(requestName);
      setLoadedSavedSnapshot(requestFingerprint());
      setRequestError(''); setRailTab('Saved'); await loadSavedData();
    } catch (error) { setRequestError(error instanceof Error ? error.message : 'Could not save this request.'); }
    finally { setSaveBusy(false); }
  }

  function addCollection() {
    if (!workspaceId) return;
    setPromptDialog({
      title: 'New collection',
      label: 'Collection name',
      placeholder: 'e.g. Auth',
      maxLength: 120,
      submitLabel: 'Create',
      onSubmit: async (collectionName) => {
        const result = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/collections`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' },
          body: JSON.stringify({ name: collectionName }),
        });
        if (!result.ok) { setRequestError('Could not create this collection.'); return; }
        await loadSavedData();
      },
    });
  }

  function deleteSaved(id: string) {
    setConfirmDialog({
      title: 'Delete saved request?',
      description: 'This saved request will be permanently removed from your workspace.',
      confirmLabel: 'Delete request',
      tone: 'danger',
      onConfirm: async () => {
        const result = await fetch(`/api/requests/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { 'X-Apiman-Client': 'local-ui' } });
        if (!result.ok) { setRequestError('Could not delete this saved request.'); return; }
        if (loadedSavedRequestId === id) { setLoadedSavedRequestId(null); setLoadedSavedName(''); setLoadedSavedSnapshot(''); }
        await loadSavedData();
      },
    });
  }

  async function moveSaved(id: string, collectionId: string | null) {
    const result = await fetch(`/api/requests/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' }, body: JSON.stringify({ collectionId }) });
    if (!result.ok) { setRequestError('Could not move this saved request.'); return; }
    await loadSavedData();
  }

  async function reorderCollections(orderedIds: string[]) {
    if (!workspaceId) return;
    const previous = collections;
    const byId = new Map(collections.map((item) => [item.id, item]));
    setCollections(
      orderedIds
        .map((id, index) => {
          const item = byId.get(id);
          return item ? { ...item, sortOrder: index } : null;
        })
        .filter((item): item is SavedCollection => item !== null),
    );
    const result = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/collections/reorder`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' },
      body: JSON.stringify({ orderedIds }),
    });
    if (!result.ok) {
      setCollections(previous);
      setRequestError('Could not reorder collections.');
      await loadSavedData();
    }
  }

  async function reorderRequests(collectionId: string | null, orderedIds: string[]) {
    if (!workspaceId) return;
    const previous = savedRequests;
    const orderMap = new Map(orderedIds.map((id, index) => [id, index]));
    const next = savedRequests
      .map((item) => {
        const nextOrder = orderMap.get(item.id);
        return nextOrder !== undefined ? { ...item, collectionId, sortOrder: nextOrder } : item;
      })
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
    setSavedRequests(next);
    const result = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/requests/reorder`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' },
      body: JSON.stringify({ collectionId, orderedIds }),
    });
    if (!result.ok) {
      setSavedRequests(previous);
      setRequestError('Could not reorder saved requests.');
      await loadSavedData();
    }
  }

  function renameCollection(id: string) {
    const current = collections.find((item) => item.id === id);
    if (!current) return;
    setPromptDialog({
      title: 'Rename collection',
      label: 'Collection name',
      initialValue: current.name,
      maxLength: 120,
      submitLabel: 'Rename',
      onSubmit: async (nextName) => {
        const result = await fetch(`/api/collections/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' },
          body: JSON.stringify({ name: nextName }),
        });
        if (!result.ok) { setRequestError('Could not rename this collection.'); return; }
        await loadSavedData();
      },
    });
  }

  function deleteCollection(id: string) {
    setConfirmDialog({
      title: 'Delete collection?',
      description: 'Its saved requests will remain under Uncategorized.',
      confirmLabel: 'Delete collection',
      tone: 'danger',
      onConfirm: async () => {
        const result = await fetch(`/api/collections/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { 'X-Apiman-Client': 'local-ui' } });
        if (!result.ok) { setRequestError('Could not delete this collection.'); return; }
        await loadSavedData();
      },
    });
  }

  async function restoreRequest(item: HistoryItem) {
    try {
      const result = await fetch(`/api/history/${encodeURIComponent(item.id)}`, { cache: 'no-store', headers: { 'X-Apiman-Client': 'local-ui' } });
      const payload = await result.json() as Record<string, unknown>;
      if (!result.ok || !isRecord(payload.response)) throw new Error('Could not load this history entry.');
      const restoredHeaders = Array.isArray(payload.headers) ? payload.headers.flatMap((value) => isRecord(value) && typeof value.key === 'string' && typeof value.value === 'string' && typeof value.enabled === 'boolean' ? [{ id: crypto.randomUUID(), key: value.key, value: value.value, enabled: value.enabled }] : []) : [];
      const restored: HistoryItem = { ...item, method: payload.method as HttpMethod, url: String(payload.url), headers: restoredHeaders, body: typeof payload.body === 'string' ? payload.body : '', allowPrivateNetwork: payload.allowPrivateNetwork === 1 || payload.allowPrivateNetwork === true, response: readProxyResponse(payload.response), responseBodyTruncated: payload.responseBodyTruncated === 1 };
      setMethod(restored.method);
      setUrl(restored.url);
      setParams(paramsFromUrl(restored.url, []));
      setHeaders(restored.headers ?? []);
      replaceRequestBody(restored.body ?? '');
      setAllowPrivateNetwork(restored.allowPrivateNetwork ?? false);
      setResponse(restored.response ?? null);
      setSelectedHistoryTruncated(restored.responseBodyTruncated ?? false);
      setRequestError('');
      setSelectedHistoryId(restored.id);
      setLoadedSavedRequestId(null);
      setHistoryDrawerOpen(false);
      setWorkView('Response');
    } catch (error) { setRequestError(error instanceof Error ? error.message : 'Could not load this history entry.'); }
  }

  function startNewRequest() {
    setMethod('GET');
    setUrl(DEFAULT_URL);
    setParams([]);
    setHeaders(defaultHeaders());
    setRequestBody('');
    setResponse(null);
    setRequestError('');
    setSelectedHistoryId(null);
    setLoadedSavedRequestId(null); setLoadedSavedName(''); setLoadedSavedSnapshot('');
    setRequestTab('Params');
    setWorkView('Request');
    urlInputRef.current?.focus();
  }

  function addRow(tab: 'Params' | 'Headers') {
    const row = newRow();
    setFocusRowId(row.id);
    if (tab === 'Params') setParams((rows) => [...rows, row]);
    else setHeaders((rows) => [...rows, row]);
  }

  function toggleHistory() {
    if (isWide) setHistoryRailOpen((open) => !open);
    else setHistoryDrawerOpen((open) => !open);
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedUsername = loginUsername.trim().toLowerCase();
    if (loginBusy || (rateLimitedUsername !== null && normalizedUsername === rateLimitedUsername)) return;
    setLoginBusy(true);
    setLoginError('');
    try {
      const result = await fetch('/api/auth/session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Apiman-Client': 'local-ui',
        },
        body: JSON.stringify({ username: loginUsername, password: loginPassword }),
      });
      const payload = (await result.json()) as { authenticated?: boolean; error?: string };
      if (!result.ok || payload.authenticated !== true) {
        if (result.status === 429) {
          setRateLimitedUsername(normalizedUsername);
        }
        throw new Error(payload.error ?? `Sign-in failed (${result.status}).`);
      }

      setRateLimitedUsername(null);

      const refreshedSession = await fetch('/api/auth/session', { cache: 'no-store' });
      const refreshedPayload = (await refreshedSession.json()) as {
        authenticated?: boolean;
        displayName?: string;
      };
      if (!refreshedSession.ok || refreshedPayload.authenticated !== true) {
        throw new Error('Sign-in succeeded, but the session could not be refreshed. Please try again.');
      }

      window.location.reload();
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : 'Sign-in failed.');
    } finally {
      setLoginBusy(false);
    }
  }

  async function signOut() {
    setRequestError('');
    try {
      const result = await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'X-Apiman-Client': 'local-ui' },
      });
      if (!result.ok) throw new Error('Could not sign out. Please try again.');
      setAuthenticated(false);
      setCurrentUserId(null);
      setDisplayName('User');
      setAccountMenuOpen(false);
      setResponse(null);
      setHistory([]);
      setSelectedHistoryId(null);
      setUrl('');
      setParams([]);
      setHeaders([]);
      setRequestBody('');
      setMethod('GET');
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : 'Could not sign out.');
    }
  }

  function deleteHistory(id: string) {
    setConfirmDialog({
      title: 'Delete history entry?',
      description: 'This entry will be permanently removed from your request history.',
      confirmLabel: 'Delete entry',
      tone: 'danger',
      onConfirm: async () => {
        const result = await fetch(`/api/history/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { 'X-Apiman-Client': 'local-ui' } });
        if (!result.ok) { setRequestError('Could not delete this history entry.'); return; }
        setHistory((items) => items.filter((item) => item.id !== id));
        if (selectedHistoryId === id) { setSelectedHistoryId(null); setSelectedHistoryTruncated(false); }
      },
    });
  }

  function clearHistory() {
    if (!history.length) return;
    setConfirmDialog({
      title: 'Clear all history?',
      description: 'Delete all saved request history on this computer? This cannot be undone.',
      confirmLabel: 'Clear history',
      tone: 'danger',
      onConfirm: async () => {
        const result = await fetch('/api/history', { method: 'DELETE', headers: { 'X-Apiman-Client': 'local-ui' } });
        if (!result.ok) { setRequestError('Could not clear request history.'); return; }
        setHistory([]); setSelectedHistoryId(null); setSelectedHistoryTruncated(false);
      },
    });
  }

  async function sendRequest() {
    if (busy) return;
    setBusy(true);
    setRequestError('');
    setResponse(null);
    setWorkView('Response');
    try {
      let target: URL;
      try {
        target = new URL(url.trim());
      } catch {
        throw new Error('Enter a complete URL, including http:// or https://.');
      }
      // The URL already contains the enabled params (kept in sync with the Params
      // table), so send it as-is instead of appending them a second time.

      const requestHeaders: Record<string, string> = {};
      for (const header of headers) {
        if (header.enabled && header.key.trim()) requestHeaders[header.key.trim()] = header.value;
      }

      const result = await fetch('/api/execute', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Apiman-Client': 'local-ui',
        },
        body: JSON.stringify({
          method,
          url: target.toString(),
          headers: requestHeaders,
          requestHeaders: headers,
          body: requestBody,
          allowPrivateNetwork,
        }),
      });
      const payload: unknown = await result.json();
      if (!result.ok) {
        if (result.status === 401) setAuthenticated(false);
        const message = isRecord(payload) && typeof payload.error === 'string'
          ? payload.error
          : `Proxy error (${result.status})`;
        throw new Error(message);
      }

      const responseData = readProxyResponse(payload);
      setResponse(responseData);
      setSelectedHistoryTruncated(false);
      const historyId = isRecord(payload) && typeof payload.historyId === 'string' ? payload.historyId : '';
      setSelectedHistoryId(historyId || null);
      if (historyId) {
      setHistory((items) => [
        {
          id: historyId,
          method,
          url: target.toString(),
          status: responseData.status,
          timeMs: responseData.timeMs,
        },
        ...items,
      ].slice(0, 100));
      }
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : 'The request could not be completed.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    sendRef.current = () => { void sendRequest(); };
    saveRef.current = () => { void saveRequest(); };
    beautifyRef.current = () => {
      if (requestTab !== 'Body') return;
      setWorkView('Request');
      beautifyBody();
    };
  });

  async function copyResponse() {
    if (!response) return;
    try {
      await navigator.clipboard.writeText(prettyBody(response.body));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      setRequestError('Could not copy to the clipboard. Select the response text and copy it manually.');
    }
  }

  const responseBody = response ? prettyBody(response.body) : '';
  const enabledParamCount = params.filter((row) => row.enabled && row.key.trim()).length;
  const enabledHeaderCount = headers.filter((row) => row.enabled && row.key.trim()).length;

  if (!sessionChecked) {
    return <div className="app-shell grid min-h-dvh place-items-center text-sm text-slate-300">Checking sign-in session…</div>;
  }

  if (!authenticated) {
    const rateLimited = rateLimitedUsername !== null && loginUsername.trim().toLowerCase() === rateLimitedUsername;
    return <LoginScreen
      username={loginUsername}
      password={loginPassword}
      error={loginError}
      busy={loginBusy}
      rateLimited={rateLimited}
      onUsernameChange={setLoginUsername}
      onPasswordChange={setLoginPassword}
      onSubmit={signIn}
    />;
  }

  const historyPanelProps = {
    items: filteredHistory,
    total: history.length,
    query,
    selectedId: selectedHistoryId,
    onQueryChange: setQuery,
    onSelect: restoreRequest,
    onExport: () => setExportHistoryOpen(true),
    onClear: () => { void clearHistory(); },
    onDelete: (id: string) => { void deleteHistory(id); },
  };
  const savedPanelProps = { requests: savedRequests, collections, selectedId: loadedSavedRequestId, onSelect: (id: string) => { void restoreSavedRequest(id); }, onDelete: (id: string) => { void deleteSaved(id); }, onMove: (id: string, collectionId: string | null) => { void moveSaved(id, collectionId); }, onReorderCollections: (orderedIds: string[]) => { void reorderCollections(orderedIds); }, onReorderRequests: (collectionId: string | null, orderedIds: string[]) => { void reorderRequests(collectionId, orderedIds); }, onRenameCollection: (id: string) => { void renameCollection(id); }, onDeleteCollection: (id: string) => { void deleteCollection(id); }, onAddCollection: () => { void addCollection(); } };
  const historyVisible = isWide ? historyRailOpen : historyDrawerOpen;
  const initials = displayName.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join('').toUpperCase();

  return (
    <div className="app-shell flex h-dvh flex-col overflow-hidden text-slate-100">
      <header className="topbar flex shrink-0 items-center justify-between gap-3 px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <IconButton
            label={historyVisible ? 'Hide request sidebar' : 'Show request sidebar'}
            tooltipAlign="left"
            aria-expanded={historyVisible}
            aria-controls={isWide ? 'history-rail' : 'history-drawer'}
            onClick={toggleHistory}
          >
            {historyVisible ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
          </IconButton>
          <img src="/APIman.ico" alt="" className="h-8 w-8 shrink-0 rounded-lg object-cover" aria-hidden="true" />
          <div className="min-w-0 leading-tight">
            <p className="text-sm font-semibold text-slate-100">APIman</p>
            <p className="hidden text-xs text-slate-400 sm:block">Local API workbench</p>
          </div>
          <nav aria-label="Workspace view" className="ml-2 inline-flex rounded-lg border border-white/10 bg-[var(--surface-inset)] p-0.5">
            <button
              type="button"
              aria-pressed={pageView === 'workbench'}
              onClick={() => setPageView('workbench')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium ${pageView === 'workbench' ? 'bg-slate-700/80 text-white' : 'text-slate-400 hover:text-slate-100'}`}
            >
              Workbench
            </button>
            <button
              type="button"
              aria-pressed={pageView === 'compare'}
              onClick={() => setPageView('compare')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${pageView === 'compare' ? 'bg-slate-700/80 text-white' : 'text-slate-400 hover:text-slate-100'}`}
            >
              <GitCompareArrows size={13} aria-hidden="true" /> Compare
            </button>
          </nav>
        </div>
        <div className="relative" onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setAccountMenuOpen(false);
          }
        }}>
          <button
            type="button"
            className="account-button"
            aria-label={`Account menu for ${displayName}`}
            aria-haspopup="menu"
            aria-expanded={accountMenuOpen}
            onClick={() => setAccountMenuOpen((open) => !open)}
          >
            <span className="hidden max-w-[160px] truncate text-sm text-slate-200 md:inline">{displayName}</span>
            <span className="avatar" aria-hidden="true">{initials}</span>
            <ChevronDown size={14} className="text-slate-400" aria-hidden="true" />
          </button>
          {accountMenuOpen && (
            <div role="menu" aria-label="Account" className="menu absolute right-0 top-[calc(100%+6px)] z-50 w-52 p-1.5">
              <div className="border-b border-white/[0.08] px-3 py-2">
                <p className="text-xs text-slate-400">Signed in as</p>
                <p className="truncate text-sm font-medium text-slate-100">{displayName}</p>
              </div>
              {userRole === 'admin' && <button type="button" role="menuitem" className="menu-item mt-1 text-slate-200 hover:bg-white/[0.06]" onClick={() => { setUsersDialogOpen(true); setAccountMenuOpen(false); }}><Rows3 size={16} aria-hidden="true" /> Users</button>}
              {userRole === 'admin' && <button type="button" role="menuitem" className="menu-item mt-1 text-slate-200 hover:bg-white/[0.06]" onClick={() => { setAuditDialogOpen(true); setAccountMenuOpen(false); }}><ShieldCheck size={16} aria-hidden="true" /> Audit log</button>}
              <button type="button" role="menuitem" className="menu-item mt-1 text-slate-200 hover:bg-white/[0.06]" onClick={() => { setChangePasswordOpen(true); setAccountMenuOpen(false); }}><LockKeyhole size={16} aria-hidden="true" /> Change password</button>
              <button type="button" role="menuitem" className="menu-item mt-1 text-rose-200 hover:bg-rose-400/10" onClick={() => void signOut()}>
                <LogOut size={16} aria-hidden="true" /> Log out
              </button>
            </div>
          )}
        </div>
      </header>

      <div className={`min-h-0 flex-1 ${pageView === 'workbench' ? 'flex' : 'hidden'}`}>
        {isWide && historyRailOpen && (
          <aside id="history-rail" aria-label="Request history" className="sidebar flex w-[236px] shrink-0 flex-col">
            <RailTabs active={railTab} onChange={setRailTab} />
            {railTab === 'History' ? <HistoryPanel {...historyPanelProps} /> : <SavedPanel {...savedPanelProps} />}
          </aside>
        )}

        {!isWide && historyDrawerOpen && (
          <div className="fixed inset-0 z-40 flex">
            <button type="button" aria-label="Close history" tabIndex={-1} className="absolute inset-0 bg-black/60" onClick={() => setHistoryDrawerOpen(false)} />
            <aside
              id="history-drawer"
              role="dialog"
              aria-modal="true"
              aria-label="Request history"
              className="sidebar drawer relative flex h-full w-[min(300px,86vw)] flex-col"
            >
              <div className="relative flex h-full w-full flex-col">
                <RailTabs active={railTab} onChange={setRailTab} />
                {railTab === 'History' ? <HistoryPanel {...historyPanelProps} onClose={() => setHistoryDrawerOpen(false)} autoFocus /> : <SavedPanel {...savedPanelProps} onClose={() => setHistoryDrawerOpen(false)} />}
              </div>
            </aside>
          </div>
        )}

        <main className="workspace flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pt-3 sm:px-4 sm:pt-4">
          <section aria-label="Request" className="panel shrink-0 p-2.5">
            <div className="flex flex-wrap gap-2 sm:flex-nowrap">
              <div className="relative w-[112px] shrink-0">
                <label htmlFor="method-select" className="sr-only">HTTP method</label>
                <select
                  id="method-select"
                  value={method}
                  onChange={(event) => setMethod(event.target.value as HttpMethod)}
                  className={`method-select h-11 w-full appearance-none rounded-lg px-3 pr-8 text-sm font-bold ring-1 ${methodStyles[method]}`}
                >
                  {methods.map((item) => <option key={item} value={item} className="bg-slate-900 text-slate-200">{item}</option>)}
                </select>
                <ChevronDown size={16} aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-300" />
              </div>
              <div className="url-field flex h-11 min-w-0 flex-1 basis-[180px] items-center rounded-lg px-3">
                <input
                  ref={urlInputRef}
                  value={url}
                  onChange={(event) => changeUrl(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) void sendRequest();
                  }}
                  placeholder="https://api.example.com/resource"
                  aria-label="Request URL"
                  inputMode="url"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  className="min-w-0 flex-1 bg-transparent font-mono text-sm text-slate-100 outline-none placeholder:text-slate-500"
                />
              </div>
              <button
                type="button"
                onClick={() => void sendRequest()}
                disabled={busy}
                aria-keyshortcuts="Control+Enter Meta+Enter"
                className="send-button flex h-11 w-full items-center justify-center gap-2 rounded-lg px-5 text-sm font-semibold text-white sm:w-auto"
              >
                {busy ? <span className="spinner" aria-hidden="true" /> : <Send size={18} aria-hidden="true" />}
                {busy ? 'Sending…' : 'Send'}
                <kbd className="hidden rounded border border-white/25 px-1.5 py-0.5 font-sans text-[11px] font-medium text-white/80 lg:inline">{sendShortcutLabel}</kbd>
              </button>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-0.5">
              <span className="hidden items-center gap-1.5 text-xs text-slate-300 sm:inline-flex">
                <ShieldCheck size={16} className="text-emerald-300" aria-hidden="true" />
                Sent through your local proxy
              </span>
              <div className="flex flex-1 flex-wrap items-center justify-between gap-2 sm:flex-none sm:justify-end">
                <button type="button" className="secondary-button" onClick={startNewRequest}>
                  <FilePlus2 size={16} aria-hidden="true" /> <span>New<span className="sr-only sm:not-sr-only"> request</span></span>
                </button>
                <button type="button" className="secondary-button" disabled={!canSave} onClick={() => void saveRequest()} aria-keyshortcuts="Control+S Meta+S" title={saveButtonTitle}>
                  {saveBusy ? <span className="spinner !h-3.5 !w-3.5" aria-hidden="true" /> : <Check size={16} aria-hidden="true" />} <span>{loadedSavedRequestId ? 'Update' : 'Save'}</span>
                  {hasUnsavedChanges && <span className="ml-0.5 h-1.5 w-1.5 rounded-full bg-amber-300" aria-label="Unsaved changes" />}
                </button>
                <PrivateNetworkControl allowed={allowPrivateNetwork} onChange={setAllowPrivateNetwork} />
              </div>
            </div>
          </section>

          <div className="segmented lg:hidden" role="group" aria-label="Workbench view">
            {(['Request', 'Response'] as WorkView[]).map((view) => (
              <button
                key={view}
                type="button"
                aria-pressed={workView === view}
                className={`segmented-option ${workView === view ? 'segmented-active' : ''}`}
                onClick={() => setWorkView(view)}
              >
                {view}
                {view === 'Response' && response && <span className={`ml-1.5 rounded px-1.5 py-0.5 text-xs ring-1 ${statusMeta(response.status).className}`}>{response.status}</span>}
                {view === 'Response' && busy && <span className="spinner ml-1.5 !h-3 !w-3" aria-hidden="true" />}
              </button>
            ))}
          </div>

          <div className="grid min-h-[320px] flex-1 grid-rows-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,45fr)_minmax(0,55fr)]">
            <section aria-label="Request editor" className={`panel min-h-0 min-w-0 flex-col overflow-hidden ${workView === 'Request' ? 'flex' : 'hidden'} lg:flex`}>
              <div className="panel-heading flex h-11 shrink-0 items-center justify-between gap-2 pl-1 pr-2">
                <TabList<RequestTab>
                  label="Request options"
                  idPrefix="request"
                  active={requestTab}
                  onChange={setRequestTab}
                  tabs={[
                    { id: 'Params', label: 'Params', icon: <ListFilter size={16} />, count: enabledParamCount },
                    { id: 'Headers', label: 'Headers', icon: <Rows3 size={16} />, count: enabledHeaderCount },
                    { id: 'Body', label: 'Body', icon: <Braces size={16} /> },
                  ]}
                />
                {requestTab !== 'Body' && (
                  <button type="button" className="ghost-button" onClick={() => addRow(requestTab)}>
                    <Plus size={16} aria-hidden="true" />
                    {requestTab === 'Params' ? 'Add parameter' : 'Add header'}
                  </button>
                )}
              </div>
              <div
                role="tabpanel"
                id={`request-panel-${requestTab}`}
                aria-labelledby={`request-tab-${requestTab}`}
                className={`min-h-0 flex-1 ${requestTab === 'Body' ? 'flex flex-col' : 'overflow-y-auto'}`}
              >
                {requestTab === 'Body' ? (
                  <>
                    <div className="editor-toolbar gap-3">
                      <span><Braces size={14} aria-hidden="true" /> JSON</span>
                      <div className="flex min-w-0 items-center gap-2">
                        <span role="status" className="min-w-0 truncate text-amber-200" title={bodyFormatError}>{requestBody.trim() ? bodyFormatError : ''}</span>
                        <button
                          type="button"
                          className="ghost-button !min-h-[26px] !px-2 !text-xs"
                          onClick={beautifyBody}
                          disabled={!requestBody.trim()}
                          aria-keyshortcuts="Shift+Alt+F"
                          title={`Format the JSON body (${isMac ? '⇧⌥F' : 'Shift+Alt+F'})`}
                        >
                          <AlignLeft size={14} aria-hidden="true" /> Format
                        </button>
                      </div>
                    </div>
                    <div className="min-h-[140px] flex-1">
                      <CodeMirror
                        ref={bodyEditorRef}
                        value={requestBody}
                        onChange={(value) => { setRequestBody(value); setBodyFormatError(''); }}
                        extensions={[json()]}
                        theme="dark"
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
                    onChange={(rows) => requestTab === 'Params' ? changeParams(rows) : setHeaders(rows)}
                    emptyTitle={requestTab === 'Params' ? 'No query parameters' : 'No headers'}
                    emptyHint={requestTab === 'Params'
                      ? 'Use “Add parameter” to append values to the request URL.'
                      : 'Use “Add header” to send headers such as Content-Type.'}
                  />
                )}
              </div>
              <div className="panel-footer flex shrink-0 items-center justify-between gap-3 px-3 text-xs text-slate-400">
                <span className="truncate">{requestTab === 'Body' ? `${new Blob([requestBody]).size} bytes` : 'Enabled rows are applied when you send'}</span>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => requestTab === 'Params' ? changeParams([]) : requestTab === 'Headers' ? setHeaders([]) : setRequestBody('')}
                >
                  Clear {requestTab === 'Params' ? 'parameters' : requestTab === 'Headers' ? 'headers' : 'body'}
                </button>
              </div>
            </section>

            <section aria-label="Response" aria-busy={busy} className={`panel min-h-0 min-w-0 flex-col overflow-hidden ${workView === 'Response' ? 'flex' : 'hidden'} lg:flex`}>
              <div className="panel-heading flex h-11 shrink-0 items-center justify-between gap-2 pl-1 pr-2">
                {response ? (
                  <TabList<ResponseTab>
                    label="Response views"
                    idPrefix="response"
                    active={responseTab}
                    onChange={setResponseTab}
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
                        <button
                          type="button"
                          onClick={() => { setCompareIncomingLeft(responseBody); setPageView('compare'); }}
                          className="ghost-button"
                          aria-label="Compare response body"
                        >
                          <GitCompareArrows size={16} aria-hidden="true" />
                          <span className="hidden sm:inline">Compare</span>
                        </button>
                        <button type="button" onClick={() => void copyResponse()} className="ghost-button" aria-label="Copy response body">
                          {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
                          {copied ? 'Copied' : 'Copy'}
                        </button>
                      </>
                    )}
                    <IconButton label="Clear response" onClick={() => { setResponse(null); setRequestError(''); setSelectedHistoryId(null); }}>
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
                  <ResponseMeta response={response} />
                  {responseTab === 'Body' ? (
                    <div role="tabpanel" id="response-panel-Body" aria-labelledby="response-tab-Body" className="flex min-h-0 flex-1 flex-col">
                      {selectedHistoryTruncated && <p role="status" className="border-b border-amber-300/20 bg-amber-400/10 px-3 py-2 text-xs text-amber-100">Response body truncated in history.</p>}
                      <CodeMirror
                        value={responseBody}
                        extensions={[json()]}
                        theme="dark"
                        height="100%"
                        className="cm-fill"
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
          </div>
        </main>
      </div>
      <div className={`min-h-0 flex-1 ${pageView === 'compare' ? 'flex' : 'hidden'}`}>
        <CompareView
          incomingLeft={compareIncomingLeft}
          onConsumeIncomingLeft={() => setCompareIncomingLeft(null)}
        />
      </div>
      {usersDialogOpen && <UsersDialog currentUserId={currentUserId} onClose={() => setUsersDialogOpen(false)} />}
      {auditDialogOpen && <AuditLogDialog onClose={() => setAuditDialogOpen(false)} />}
      {changePasswordOpen && <ChangePasswordDialog onClose={() => setChangePasswordOpen(false)} />}
      {exportHistoryOpen && <ExportHistoryModal count={history.length} onClose={() => setExportHistoryOpen(false)} />}
      <ConfirmModal
        open={confirmDialog !== null}
        title={confirmDialog?.title ?? ''}
        description={confirmDialog?.description ?? ''}
        confirmLabel={confirmDialog?.confirmLabel ?? 'Confirm'}
        tone={confirmDialog?.tone}
        busy={confirmBusy}
        onCancel={() => { if (!confirmBusy) setConfirmDialog(null); }}
        onConfirm={() => {
          if (!confirmDialog || confirmBusy) return;
          setConfirmBusy(true);
          void confirmDialog.onConfirm().finally(() => {
            setConfirmBusy(false);
            setConfirmDialog(null);
          });
        }}
      />
      <PromptModal
        open={promptDialog !== null}
        title={promptDialog?.title ?? ''}
        label={promptDialog?.label ?? ''}
        initialValue={promptDialog?.initialValue}
        placeholder={promptDialog?.placeholder}
        maxLength={promptDialog?.maxLength}
        submitLabel={promptDialog?.submitLabel}
        busy={promptBusy}
        onCancel={() => { if (!promptBusy) setPromptDialog(null); }}
        onSubmit={(value) => {
          if (!promptDialog || promptBusy) return;
          setPromptBusy(true);
          void promptDialog.onSubmit(value).finally(() => {
            setPromptBusy(false);
            setPromptDialog(null);
          });
        }}
      />
    </div>
  );
}

function ResponseMeta({ response }: { response: ProxyResponse }) {
  const meta = statusMeta(response.status);
  const contentType = response.headers['content-type']?.split(';')[0];
  return (
    <div className="response-meta flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1.5 px-3 py-2 text-sm">
      <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-semibold ring-1 ${meta.className}`}>
        {response.status} {response.statusText}
        <span className="sr-only">({meta.label})</span>
      </span>
      <span className="text-slate-400">Time <span className="font-medium text-slate-100">{response.timeMs} ms</span></span>
      <span className="text-slate-400">Size <span className="font-medium text-slate-100">{formatSize(response.sizeBytes)}</span></span>
      {contentType && <span className="min-w-0 truncate text-slate-400">Type <span className="font-medium text-slate-100">{contentType}</span></span>}
    </div>
  );
}

function PrivateNetworkControl({ allowed, onChange }: { allowed: boolean; onChange: (value: boolean) => void }) {
  return (
    <div className="flex items-center gap-0.5">
      <button
        type="button"
        role="switch"
        aria-checked={allowed}
        aria-describedby="private-network-help"
        onClick={() => onChange(!allowed)}
        className={`switch-button ${allowed ? 'text-amber-200' : 'text-slate-200'}`}
      >
        <span className={`switch-track ${allowed ? 'switch-on' : ''}`} aria-hidden="true"><span className="switch-thumb" /></span>
        {allowed ? <ShieldAlert size={16} className="text-amber-300" aria-hidden="true" /> : <ShieldCheck size={16} className="text-slate-400" aria-hidden="true" />}
        <span>Private<span className="sr-only sm:not-sr-only">&nbsp;network</span>: <strong className="font-semibold">{allowed ? 'Allowed' : 'Blocked'}</strong></span>
      </button>
      <button type="button" className="icon-button has-tip" aria-label="About private network access" aria-describedby="private-network-help">
        <Info size={16} aria-hidden="true" />
        <span id="private-network-help" role="tooltip" className="tip tip-right tip-wrap">
          When allowed, the proxy may reach localhost and private network addresses (such as 10.x, 172.16–31.x, and 192.168.x).
          Cloud metadata endpoints stay blocked either way.
        </span>
      </button>
    </div>
  );
}

function IconButton({
  label,
  tooltipAlign = 'right',
  children,
  className = '',
  ...rest
}: {
  label: string;
  tooltipAlign?: 'left' | 'right';
  children: ReactNode;
  className?: string;
  onClick?: () => void;
  disabled?: boolean;
  'aria-expanded'?: boolean;
  'aria-controls'?: string;
}) {
  return (
    <button type="button" aria-label={label} className={`icon-button has-tip ${className}`} {...rest}>
      <span aria-hidden="true" className="contents">{children}</span>
      <span aria-hidden="true" className={`tip ${tooltipAlign === 'left' ? 'tip-left' : 'tip-right'}`}>{label}</span>
    </button>
  );
}

function TabList<T extends string>({
  label,
  idPrefix,
  tabs,
  active,
  onChange,
}: {
  label: string;
  idPrefix: string;
  tabs: { id: T; label: string; icon?: ReactNode; count?: number }[];
  active: T;
  onChange: (tab: T) => void;
}) {
  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const index = tabs.findIndex((tab) => tab.id === active);
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else return;
    event.preventDefault();
    const nextTab = tabs[next];
    if (!nextTab) return;
    onChange(nextTab.id);
    document.getElementById(`${idPrefix}-tab-${nextTab.id}`)?.focus();
  }

  return (
    <div role="tablist" aria-label={label} className="flex h-full min-w-0 items-stretch overflow-x-auto" onKeyDown={onKeyDown}>
      {tabs.map((tab) => {
        const selected = tab.id === active;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`${idPrefix}-tab-${tab.id}`}
            aria-selected={selected}
            aria-controls={`${idPrefix}-panel-${tab.id}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.id)}
            className={`tab-button ${selected ? 'tab-active' : ''}`}
          >
            <span aria-hidden="true" className="hidden sm:contents">{tab.icon}</span>
            {tab.label}
            {tab.count ? <span className="tab-count"><span className="sr-only">(</span>{tab.count}<span className="sr-only"> enabled)</span></span> : null}
          </button>
        );
      })}
    </div>
  );
}

function RailTabs({ active, onChange }: { active: RailTab; onChange: (tab: RailTab) => void }) {
  return <div role="tablist" aria-label="Request sidebar" className="flex border-b border-white/[0.08] px-2">
    {(['History', 'Saved'] as RailTab[]).map((tab) => <button key={tab} type="button" role="tab" aria-selected={active === tab} className={`tab-button h-11 flex-1 justify-center ${active === tab ? 'tab-active' : ''}`} onClick={() => onChange(tab)}>{tab}</button>)}
  </div>;
}

function SavedPanel({ requests, collections, selectedId, onSelect, onDelete, onMove, onReorderCollections, onReorderRequests, onRenameCollection, onDeleteCollection, onAddCollection, onClose }: {
  requests: SavedSummary[]; collections: SavedCollection[]; selectedId: string | null;
  onSelect: (id: string) => void; onDelete: (id: string) => void; onMove: (id: string, collectionId: string | null) => void;
  onReorderCollections: (orderedIds: string[]) => void; onReorderRequests: (collectionId: string | null, orderedIds: string[]) => void;
  onRenameCollection: (id: string) => void; onDeleteCollection: (id: string) => void; onAddCollection: () => void; onClose?: () => void;
}) {
  const [dragState, setDragState] = useState<{ kind: 'collection' | 'request'; id: string; collectionId: string | null } | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const groups = [...collections.map((collection) => ({ id: collection.id, name: collection.name })), { id: null, name: 'Uncategorized' }];

  function swapIds(ids: string[], fromIndex: number, toIndex: number): string[] {
    if (toIndex < 0 || toIndex >= ids.length) return ids;
    const copy = [...ids];
    const [moved] = copy.splice(fromIndex, 1);
    if (moved === undefined) return ids;
    copy.splice(toIndex, 0, moved);
    return copy;
  }

  function handleCollectionDrop(targetCollectionId: string) {
    if (!dragState) return;
    if (dragState.kind === 'collection') {
      const ids = collections.map((c) => c.id);
      const fromIndex = ids.indexOf(dragState.id);
      const toIndex = ids.indexOf(targetCollectionId);
      if (fromIndex !== -1 && toIndex !== -1 && fromIndex !== toIndex) {
        onReorderCollections(swapIds(ids, fromIndex, toIndex));
      }
    } else if (dragState.kind === 'request') {
      const targetIds = requests.filter((r) => r.collectionId === targetCollectionId && r.id !== dragState.id).map((r) => r.id);
      onReorderRequests(targetCollectionId, [...targetIds, dragState.id]);
    }
    setDragState(null);
    setDropTarget(null);
  }

  function handleUncategorizedDrop() {
    if (dragState?.kind === 'request') {
      const targetIds = requests.filter((r) => r.collectionId === null && r.id !== dragState.id).map((r) => r.id);
      onReorderRequests(null, [...targetIds, dragState.id]);
    }
    setDragState(null);
    setDropTarget(null);
  }

  function handleRequestDrop(targetCollectionId: string | null, targetRequestId: string) {
    if (!dragState || dragState.kind !== 'request' || dragState.id === targetRequestId) {
      setDragState(null);
      setDropTarget(null);
      return;
    }
    const targetIds = requests.filter((r) => r.collectionId === targetCollectionId && r.id !== dragState.id).map((r) => r.id);
    const insertAt = targetIds.indexOf(targetRequestId);
    if (insertAt === -1) return;
    targetIds.splice(insertAt, 0, dragState.id);
    onReorderRequests(targetCollectionId, targetIds);
    setDragState(null);
    setDropTarget(null);
  }

  return <>
    <div className="flex h-12 shrink-0 items-center justify-between gap-2 pl-4 pr-2">
      <h2 className="text-sm font-semibold text-slate-200">Saved {requests.length > 0 && <span className="font-normal text-slate-400">({requests.length})</span>}</h2>
      <div className="flex items-center gap-1"><IconButton label="Add collection" onClick={onAddCollection}><Plus size={16} /></IconButton>{onClose && <IconButton label="Close request sidebar" onClick={onClose}><X size={16} /></IconButton>}</div>
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
      {requests.length || collections.length ? groups.map((group) => {
        const entries = requests.filter((item) => item.collectionId === group.id);
        const collectionIndex = group.id !== null ? collections.findIndex((c) => c.id === group.id) : -1;
        const collectionDropKey = `col:${group.id ?? 'uncategorized'}`;
        return <section key={group.id ?? 'uncategorized'} className="mb-3">
          <div
            draggable={group.id !== null}
            onDragStart={(event) => {
              if (group.id === null) return;
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('text/plain', group.id);
              setDragState({ kind: 'collection', id: group.id, collectionId: null });
            }}
            onDragOver={(event) => {
              if (!dragState) return;
              if (dragState.kind === 'collection' && group.id === null) return;
              event.preventDefault();
              setDropTarget(collectionDropKey);
            }}
            onDragLeave={() => { if (dropTarget === collectionDropKey) setDropTarget(null); }}
            onDrop={(event) => {
              event.preventDefault();
              if (group.id !== null) handleCollectionDrop(group.id);
              else handleUncategorizedDrop();
            }}
            onDragEnd={() => { setDragState(null); setDropTarget(null); }}
            className={`flex items-center justify-between gap-1 rounded px-1.5 py-1.5 ${dropTarget === collectionDropKey ? 'bg-sky-500/15 ring-1 ring-sky-400/50' : ''}`}
          >
            <div className="flex min-w-0 items-center gap-1">
              {group.id !== null && <GripVertical size={13} className="shrink-0 cursor-grab text-slate-500 active:cursor-grabbing" aria-hidden="true" />}
              <h3 className="truncate text-xs font-semibold uppercase tracking-wide text-slate-400">{group.name}</h3>
            </div>
            {group.id !== null && (
              <span className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  disabled={collectionIndex <= 0}
                  onClick={() => onReorderCollections(swapIds(collections.map((c) => c.id), collectionIndex, collectionIndex - 1))}
                  aria-label={`Move collection ${group.name} up`}
                  className="rounded p-0.5 text-slate-400 hover:bg-white/[0.08] hover:text-slate-100 disabled:opacity-30"
                >
                  <ArrowUp size={13} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={collectionIndex >= collections.length - 1}
                  onClick={() => onReorderCollections(swapIds(collections.map((c) => c.id), collectionIndex, collectionIndex + 1))}
                  aria-label={`Move collection ${group.name} down`}
                  className="rounded p-0.5 text-slate-400 hover:bg-white/[0.08] hover:text-slate-100 disabled:opacity-30"
                >
                  <ArrowDown size={13} aria-hidden="true" />
                </button>
                <button type="button" className="ml-0.5 text-[11px] text-slate-400 hover:text-slate-100" onClick={() => onRenameCollection(group.id as string)} aria-label={`Rename collection ${group.name}`}>Rename</button>
                <button type="button" className="ml-0.5 text-[11px] text-rose-300 hover:text-rose-100" onClick={() => onDeleteCollection(group.id as string)} aria-label={`Delete collection ${group.name}`}>Delete</button>
              </span>
            )}
          </div>
          {entries.length ? <ul>{entries.map((item, entryIndex) => {
            const reqDropKey = `req:${item.id}`;
            return <li
              key={item.id}
              draggable
              onDragStart={(event) => {
                event.stopPropagation();
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', item.id);
                setDragState({ kind: 'request', id: item.id, collectionId: item.collectionId });
              }}
              onDragOver={(event) => {
                if (!dragState || dragState.kind !== 'request' || dragState.id === item.id) return;
                event.preventDefault();
                event.stopPropagation();
                setDropTarget(reqDropKey);
              }}
              onDragLeave={() => { if (dropTarget === reqDropKey) setDropTarget(null); }}
              onDrop={(event) => {
                event.preventDefault();
                event.stopPropagation();
                handleRequestDrop(group.id, item.id);
              }}
              onDragEnd={() => { setDragState(null); setDropTarget(null); }}
              className={`group relative rounded-lg ${dropTarget === reqDropKey ? 'border-t-2 border-sky-400' : ''}`}
            >
              <button type="button" onClick={() => onSelect(item.id)} aria-current={selectedId === item.id ? 'true' : undefined} className={`history-item flex w-full items-start gap-1.5 rounded-lg px-2 py-2 text-left ${selectedId === item.id ? 'history-selected' : ''}`}>
                <GripVertical size={13} className="mt-1 shrink-0 cursor-grab text-slate-500 active:cursor-grabbing" aria-hidden="true" />
                <span className={`mt-0.5 w-[50px] shrink-0 rounded px-1 py-0.5 text-center text-[11px] font-bold ring-1 ${methodStyles[item.method]}`}>{item.method}</span>
                <span className="min-w-0 flex-1"><span className="block truncate text-sm text-slate-100">{item.name}</span><span className="block truncate font-mono text-xs text-slate-400" title={item.url}>{item.url}</span></span>
              </button>
              <div className="flex items-center gap-0.5 px-2 pb-1">
                <label className="sr-only" htmlFor={`collection-${item.id}`}>Move {item.name} to collection</label>
                <select id={`collection-${item.id}`} value={item.collectionId ?? ''} onChange={(event) => onMove(item.id, event.target.value || null)} className="min-w-0 flex-1 bg-transparent text-xs text-slate-400"><option value="">Uncategorized</option>{collections.map((collection) => <option key={collection.id} value={collection.id} className="bg-slate-900 text-slate-200">{collection.name}</option>)}</select>
                <button
                  type="button"
                  disabled={entryIndex <= 0}
                  onClick={() => onReorderRequests(group.id, swapIds(entries.map((r) => r.id), entryIndex, entryIndex - 1))}
                  aria-label={`Move request ${item.name} up`}
                  className="rounded p-1 text-slate-400 hover:bg-white/[0.08] hover:text-slate-100 disabled:opacity-30"
                >
                  <ArrowUp size={13} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={entryIndex >= entries.length - 1}
                  onClick={() => onReorderRequests(group.id, swapIds(entries.map((r) => r.id), entryIndex, entryIndex + 1))}
                  aria-label={`Move request ${item.name} down`}
                  className="rounded p-1 text-slate-400 hover:bg-white/[0.08] hover:text-slate-100 disabled:opacity-30"
                >
                  <ArrowDown size={13} aria-hidden="true" />
                </button>
                <button type="button" onClick={() => onDelete(item.id)} aria-label={`Delete saved request ${item.name}`} className="rounded p-1 text-slate-400 hover:bg-rose-400/10 hover:text-rose-200"><Trash2 size={14} aria-hidden="true" /></button>
              </div>
            </li>;
          })}</ul> : <p className="px-2.5 pb-2 text-xs text-slate-500">No requests in this collection.</p>}
        </section>;
      }) : <div className="px-3 py-8 text-center"><Rows3 size={18} className="mx-auto mb-2 text-slate-500" aria-hidden="true" /><p className="text-sm text-slate-300">No saved requests</p><p className="mt-1 text-xs leading-5 text-slate-400">Use Save in the request bar to keep a request here.</p></div>}
    </div>
  </>;
}

function HistoryPanel({
  items,
  total,
  query,
  selectedId,
  onQueryChange,
  onSelect,
  onExport,
  onClear,
  onDelete,
  onClose,
  autoFocus = false,
}: {
  items: HistoryItem[];
  total: number;
  query: string;
  selectedId: string | null;
  onQueryChange: (value: string) => void;
  onSelect: (item: HistoryItem) => void;
  onExport: () => void;
  onClear: () => void;
  onDelete: (id: string) => void;
  onClose?: () => void;
  autoFocus?: boolean;
}) {
  return (
    <>
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 pl-4 pr-2">
        <h2 className="text-sm font-semibold text-slate-200">
          History {total > 0 && <span className="font-normal text-slate-400">({total})</span>}
        </h2>
        <div className="flex items-center gap-0.5">
          <IconButton label="Export history" onClick={onExport} disabled={total === 0}>
            <Download size={16} />
          </IconButton>
          <IconButton label="Clear history" onClick={onClear} disabled={total === 0}>
            <Trash2 size={16} />
          </IconButton>
          {onClose && <IconButton label="Close history" onClick={onClose}><X size={16} /></IconButton>}
        </div>
      </div>
      <p className="shrink-0 px-4 pb-2 text-[11px] leading-4 text-slate-400">History is saved on this computer (last 100 requests).</p>
      <div className="shrink-0 px-3 pb-2">
        <label className="search-box flex items-center gap-2 rounded-md px-2.5">
          <Search size={16} className="shrink-0 text-slate-400" aria-hidden="true" />
          <span className="sr-only">Filter history</span>
          <input
            type="search"
            value={query}
            autoFocus={autoFocus}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Filter history"
            className="h-9 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
          />
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {items.length ? (
          <ul className="space-y-0.5">
            {items.map((item) => {
              const { host, path } = splitUrl(item.url);
              const selected = item.id === selectedId;
              const meta = statusMeta(item.status);
              return (
                <li key={item.id} className="group relative">
                  <button
                    type="button"
                    onClick={() => onSelect(item)}
                    aria-current={selected ? 'true' : undefined}
                    className={`history-item flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left ${selected ? 'history-selected' : ''}`}
                  >
                    <span className={`mt-0.5 w-[52px] shrink-0 rounded px-1 py-0.5 text-center text-[11px] font-bold ring-1 ${methodStyles[item.method]}`}>{item.method}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono text-[13px] text-slate-100" title={item.url}>{path}</span>
                      <span className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-400">
                        <span className="min-w-0 truncate">{host}</span>
                        <span aria-hidden="true">·</span>
                        <span className={`shrink-0 rounded px-1 ring-1 ${meta.className}`}>{item.status}</span>
                        <span className="shrink-0">{item.timeMs} ms</span>
                      </span>
                    </span>
                  </button>
                  <button type="button" onClick={() => onDelete(item.id)} aria-label={`Delete ${item.method} ${path} from history`} className="absolute right-2 top-2 hidden rounded p-1 text-slate-400 hover:bg-rose-400/10 hover:text-rose-200 focus-visible:block group-hover:block">
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="px-3 py-8 text-center">
            <Clock3 size={18} className="mx-auto mb-2 text-slate-500" aria-hidden="true" />
            <p className="text-sm text-slate-300">{total ? 'No matching requests' : 'No requests yet'}</p>
            <p className="mt-1 text-xs leading-5 text-slate-400">{total ? 'Try a different filter.' : 'Requests you send appear here.'}</p>
          </div>
        )}
      </div>
    </>
  );
}

interface AdminUser { id: string; username: string; displayName: string; role: 'admin' | 'user'; isActive: number }
function UsersDialog({ currentUserId, onClose }: { currentUserId: string | null; onClose: () => void }) {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'admin' | 'user'>('user');
  const [resetUserId, setResetUserId] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [pendingDeleteUser, setPendingDeleteUser] = useState<AdminUser | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  async function reload() {
    const result = await fetch('/api/admin/users', { cache: 'no-store', headers: { 'X-Apiman-Client': 'local-ui' } });
    if (!result.ok) { setError('Could not load users.'); return; }
    setUsers(await result.json() as AdminUser[]);
  }
  useEffect(() => { void reload(); }, []);
  async function mutate(url: string, method: string, body?: unknown) {
    const result = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    if (!result.ok) { const payload = await result.json() as { error?: string }; setError(payload.error ?? 'User update failed.'); return; }
    setError(''); await reload();
  }
  async function addUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await mutate('/api/admin/users', 'POST', { username: newUsername, displayName: newDisplayName, password: newPassword, role: newRole });
    setNewUsername(''); setNewDisplayName(''); setNewPassword(''); setCreateOpen(false);
  }
  return <div className="fixed inset-0 z-50 grid place-items-center bg-black/65 p-3" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="users-title" className="panel flex max-h-[min(80dvh,720px)] w-full max-w-2xl flex-col overflow-hidden shadow-2xl">
      <header className="panel-heading flex h-12 shrink-0 items-center justify-between px-4"><h2 id="users-title" className="font-semibold">Users</h2><div className="flex items-center gap-1"><button type="button" className="secondary-button" onClick={() => setCreateOpen((open) => !open)}><Plus size={15} /> Add user</button><IconButton label="Close users" onClick={onClose}><X size={16} /></IconButton></div></header>
      {error && <p role="alert" className="mx-3 mt-3 rounded border border-rose-400/30 bg-rose-500/10 p-2 text-sm text-rose-100">{error}</p>}
      {createOpen && <form onSubmit={(event) => void addUser(event)} className="grid gap-2 border-b border-white/10 p-3 sm:grid-cols-2"><label className="text-xs text-slate-300">Username<input className="form-input mt-1" value={newUsername} onChange={(event) => setNewUsername(event.target.value)} autoComplete="off" required /></label><label className="text-xs text-slate-300">Display name<input className="form-input mt-1" value={newDisplayName} onChange={(event) => setNewDisplayName(event.target.value)} required /></label><label className="text-xs text-slate-300">Initial password<input className="form-input mt-1" type="password" minLength={8} maxLength={256} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} autoComplete="new-password" required /></label><label className="text-xs text-slate-300">Role<select className="form-input mt-1" value={newRole} onChange={(event) => setNewRole(event.target.value as 'admin' | 'user')}><option value="user">User</option><option value="admin">Admin</option></select></label><button type="submit" className="send-button h-10 rounded-lg text-sm font-semibold sm:col-span-2">Create user</button></form>}
      <div className="min-h-0 flex-1 overflow-auto p-3"><ul className="space-y-2">{users.map((user) => {
        const isSelf = currentUserId !== null && user.id === currentUserId;
        const selfDeleteTipId = `self-delete-tip-${user.id}`;
        const selfDeleteMessage = "You can't delete the account you're currently signed in with.";
        return <li key={user.id} className="rounded-lg border border-white/10 p-3"><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="truncate text-sm font-medium">{user.displayName} <span className="text-slate-400">@{user.username}</span>{isSelf && <span className="ml-1.5 rounded bg-sky-500/15 px-1.5 py-0.5 text-[11px] font-medium text-sky-200">You</span>}</p><p className="mt-1 text-xs text-slate-400">{user.role} · {user.isActive ? 'Active' : 'Disabled'}</p></div><div className="flex flex-wrap gap-1"><button type="button" className="text-button" onClick={() => void mutate(`/api/admin/users/${user.id}`, 'PATCH', { isActive: !user.isActive })}>{user.isActive ? 'Disable' : 'Enable'}</button><button type="button" className="text-button" onClick={() => setResetUserId((current) => current === user.id ? null : user.id)}>Reset password</button><button type="button" className="text-button" onClick={() => void mutate(`/api/admin/users/${user.id}`, 'PATCH', { role: user.role === 'admin' ? 'user' : 'admin' })}>{user.role === 'admin' ? 'Make user' : 'Make admin'}</button>{isSelf ? <button type="button" aria-disabled="true" aria-describedby={selfDeleteTipId} title={selfDeleteMessage} className="text-button has-tip cursor-not-allowed text-rose-200/45 hover:text-rose-200/45 hover:no-underline" onClick={(event) => event.preventDefault()}>Delete<span id={selfDeleteTipId} role="tooltip" className="tip tip-right tip-wrap">{selfDeleteMessage}</span></button> : <button type="button" className="text-button text-rose-200" onClick={() => setPendingDeleteUser(user)}>Delete</button>}</div></div>{resetUserId === user.id && <form className="mt-3 flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); void mutate(`/api/admin/users/${user.id}/password`, 'POST', { password: resetPassword }).then(() => { setResetUserId(null); setResetPassword(''); }); }}><label className="sr-only" htmlFor={`reset-password-${user.id}`}>New password for {user.username}</label><input id={`reset-password-${user.id}`} className="form-input min-w-0 flex-1" type="password" autoComplete="new-password" minLength={8} maxLength={256} value={resetPassword} onChange={(event) => setResetPassword(event.target.value)} placeholder="New password" required /><button type="submit" className="secondary-button">Reset</button></form>}</li>;
      })}</ul></div>
    </section>
    <ConfirmModal
      open={pendingDeleteUser !== null}
      title="Delete user?"
      description={pendingDeleteUser ? `Delete ${pendingDeleteUser.username} and their saved data? This cannot be undone.` : ''}
      confirmLabel="Delete user"
      tone="danger"
      busy={deleteBusy}
      onCancel={() => { if (!deleteBusy) setPendingDeleteUser(null); }}
      onConfirm={() => {
        if (!pendingDeleteUser || deleteBusy) return;
        const targetId = pendingDeleteUser.id;
        setDeleteBusy(true);
        void mutate(`/api/admin/users/${targetId}`, 'DELETE').finally(() => {
          setDeleteBusy(false);
          setPendingDeleteUser(null);
        });
      }}
    />
  </div>;
}

function LoginScreen({
  username,
  password,
  error,
  busy,
  rateLimited,
  onUsernameChange,
  onPasswordChange,
  onSubmit,
}: {
  username: string;
  password: string;
  error: string;
  busy: boolean;
  rateLimited: boolean;
  onUsernameChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <main className="app-shell grid min-h-dvh place-items-center px-4 py-10">
      <section className="panel w-full max-w-[410px] p-6 sm:p-8">
        <div className="mb-7 flex flex-col items-center text-center">
          <img src="/APIman.png" alt="APIman logo" className="mb-3 h-24 w-auto object-contain drop-shadow-[0_4px_16px_rgba(45,212,191,0.18)]" />
          <p className="text-xl font-bold tracking-tight text-slate-100">APIman</p>
          <p className="mt-0.5 text-[11px] font-medium uppercase tracking-[0.14em] text-slate-400">Fast &amp; reliable API client</p>
        </div>
        <div className="mb-6">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-sky-300"><LockKeyhole size={14} aria-hidden="true" /> Private workspace</div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-100">Sign in to continue</h1>
          <p className="mt-2 text-sm leading-6 text-slate-400">Sign in with your APIman account.</p>
        </div>
        <form onSubmit={onSubmit}>
          <label className="mb-4 block text-sm text-slate-300">Username<input autoComplete="username" autoFocus value={username} onChange={(event) => onUsernameChange(event.target.value)} className="form-input mt-1.5" placeholder="Proxy username" required /></label>
          <label className="block text-sm text-slate-300">Password<input autoComplete="current-password" type="password" value={password} onChange={(event) => onPasswordChange(event.target.value)} className="form-input mt-1.5" placeholder="Proxy password" required /></label>
          {error && <div role="alert" className="mt-4 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2.5 text-sm leading-5 text-rose-100">{error}</div>}
          <button type="submit" disabled={busy || rateLimited} title={rateLimited ? 'Too many sign-in attempts for this username. Change username or try again later.' : undefined} className="send-button mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-lg text-sm font-semibold text-white disabled:!cursor-not-allowed">
            {busy ? <span className="spinner" aria-hidden="true" /> : <ShieldCheck size={18} aria-hidden="true" />}{busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <div className="mt-5 flex items-start gap-2 border-t border-white/[0.08] pt-4 text-xs leading-5 text-slate-400"><ShieldCheck size={16} className="mt-0.5 shrink-0 text-emerald-300" aria-hidden="true" />Your sign-in uses a secure session cookie stored by the local server.</div>
      </section>
    </main>
  );
}

function KeyValueEditor({
  noun,
  rows,
  focusRowId,
  onChange,
  emptyTitle,
  emptyHint,
}: {
  noun: string;
  rows: KeyValueRow[];
  focusRowId: string | null;
  onChange: (rows: KeyValueRow[]) => void;
  emptyTitle: string;
  emptyHint: string;
}) {
  function update(id: string, patch: Partial<KeyValueRow>) {
    onChange(rows.map((item) => item.id === id ? { ...item, ...patch } : item));
  }

  if (rows.length === 0) {
    return (
      <div className="grid h-full min-h-[160px] place-items-center px-6 text-center">
        <div>
          <p className="text-sm text-slate-200">{emptyTitle}</p>
          <p className="mt-1 text-sm text-slate-400">{emptyHint}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="pb-2">
      <div className="kv-grid kv-header hidden px-3 text-xs font-medium text-slate-400 sm:grid" aria-hidden="true">
        <span />
        <span className="pl-2">Key</span>
        <span className="pl-2">Value</span>
        <span />
      </div>
      <ul>
        {rows.map((row, index) => {
          const name = `${noun} ${index + 1}`;
          return (
            <li key={row.id} className={`kv-grid kv-row px-3${row.enabled ? '' : 'kv-disabled'}`}>
              <input
                type="checkbox"
                checked={row.enabled}
                onChange={(event) => update(row.id, { enabled: event.target.checked })}
                className="kv-check"
                aria-label={`Enable ${row.key.trim() || name.toLowerCase()}`}
              />
              <label className="kv-key min-w-0">
                <span className="kv-label">Key</span>
                <input
                  value={row.key}
                  autoFocus={row.id === focusRowId}
                  onChange={(event) => update(row.id, { key: event.target.value })}
                  placeholder="Key"
                  aria-label={`${name} key`}
                  spellCheck={false}
                  className="kv-input"
                />
              </label>
              <label className="kv-value min-w-0">
                <span className="kv-label">Value</span>
                <input
                  value={row.value}
                  onChange={(event) => update(row.id, { value: event.target.value })}
                  placeholder="Value"
                  aria-label={`${name} value`}
                  spellCheck={false}
                  className="kv-input"
                />
              </label>
              <button
                type="button"
                className="kv-remove"
                onClick={() => onChange(rows.filter((item) => item.id !== row.id))}
                aria-label={`Remove ${row.key.trim() || name.toLowerCase()}`}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default App;
