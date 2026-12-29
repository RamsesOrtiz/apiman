import {
  Suspense,
  lazy,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import type { ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { isolateHistory } from '@codemirror/commands';
import { ChevronDown, Send, X } from 'lucide-react';
import {
  ALL_FEATURES,
  type FeatureKey,
  type HistoryItem,
  type HttpMethod,
  type KeyValueRow,
  type PageView,
  type ProxyAuthConfig,
  type RailTab,
  type RequestTab,
  type ResponseTab,
  type WorkView,
} from './types';
import {
  DEFAULT_REQUEST_SNAPSHOT,
  DEFAULT_URL,
  buildRequestFingerprint,
  defaultHeaders,
  isMac,
  isRecord,
  methodStyles,
  methods,
  newRow,
  paramsFromUrl,
  prettyBody,
  readProxyResponse,
  sendShortcutLabel,
  statusMeta,
  urlWithParams,
} from './utils/http';
import { LoginScreen } from './components/LoginScreen';
import { ThemeProvider, type ThemeMode } from './theme';
import { ImportCurlModal } from './components/ImportCurlModal';
import { EnvironmentsDialog } from './components/EnvironmentsDialog';
import { CollectionsTransferModal } from './components/CollectionsTransferModal';
import { FeatureAccessDialog } from './components/FeatureAccessDialog';
import { UsersDialog } from './components/UsersDialog';
import { HistoryPanel, RailTabs, SavedPanel } from './components/Sidebar';
import { ResponsePane } from './components/ResponsePane';
import { ConfirmModal, PromptModal } from './components/Modal';
import { ChangePasswordDialog } from './components/ChangePasswordDialog';
import { ExportHistoryModal } from './components/ExportHistoryModal';
import { AuditLogDialog } from './components/AuditLogDialog';
import { AssertionsDialog } from './components/AssertionsDialog';
import { SnapshotsModal } from './components/SnapshotsModal';
import { TicketsDialog } from './components/TicketsDialog';
import { MocksView } from './components/MocksView';
import { RunnerView } from './components/RunnerView';

const CompareView = lazy(() => import('./components/CompareView').then((m) => ({ default: m.CompareView })));
const WebTokenView = lazy(() => import('./components/WebTokenView').then((m) => ({ default: m.WebTokenView })));
const LoadTestView = lazy(() => import('./components/LoadTestView').then((m) => ({ default: m.LoadTestView })));
const MonitorsView = lazy(() => import('./components/MonitorsView').then((m) => ({ default: m.MonitorsView })));
const SoapXmlView = lazy(() => import('./components/SoapXmlView').then((m) => ({ default: m.SoapXmlView })));
const DocsView = lazy(() => import('./components/DocsView').then((m) => ({ default: m.DocsView })));

const viewFallback = (
  <div className="grid flex-1 place-items-center text-xs text-slate-400">Loading view…</div>
);
import { TemplateInput } from './components/TemplateInput';
import { AppHeader } from './components/AppHeader';
import { RequestToolbar } from './components/RequestToolbar';
import { RequestEditorPane } from './components/RequestEditorPane';
import { useMediaQuery } from './hooks/useMediaQuery';
import { useEnvironments } from './hooks/useEnvironments';
import { useHistory } from './hooks/useHistory';
import { useSavedRequests } from './hooks/useSavedRequests';
import { useRequestRunner } from './hooks/useRequestRunner';
import type { ParsedCurlRequest } from './utils/curl';

function App() {
  const [method, setMethod] = useState<HttpMethod>('GET');
  const [url, setUrl] = useState(DEFAULT_URL);
  const [requestTab, setRequestTab] = useState<RequestTab>('Params');
  const [responseTab, setResponseTab] = useState<ResponseTab>('Body');
  const [params, setParams] = useState<KeyValueRow[]>([]);
  const [headers, setHeaders] = useState<KeyValueRow[]>(defaultHeaders);
  const [auth, setAuth] = useState<ProxyAuthConfig>({ type: 'none' });
  const [authDecryptError, setAuthDecryptError] = useState(false);
  const [requestBody, setRequestBody] = useState('');
  const [bodyFormatError, setBodyFormatError] = useState('');
  const [focusRowId, setFocusRowId] = useState<string | null>(null);
  const [allowPrivateNetwork, setAllowPrivateNetwork] = useState(false);
  const [railTab, setRailTab] = useState<RailTab>('History');
  const [loadedSavedRequestId, setLoadedSavedRequestId] = useState<string | null>(null);
  const [loadedSavedName, setLoadedSavedName] = useState('');
  const [loadedSavedSnapshot, setLoadedSavedSnapshot] = useState('');
  const [saveBusy, setSaveBusy] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<'admin' | 'user'>('user');
  const [userFeatures, setUserFeatures] = useState<FeatureKey[]>(() => [...ALL_FEATURES]);
  const [usersDialogOpen, setUsersDialogOpen] = useState(false);
  const [featureAccessOpen, setFeatureAccessOpen] = useState(false);
  const [auditDialogOpen, setAuditDialogOpen] = useState(false);
  const [assertionsDialogOpen, setAssertionsDialogOpen] = useState(false);
  const [snapshotsModalOpen, setSnapshotsModalOpen] = useState(false);
  const [ticketsDialogOpen, setTicketsDialogOpen] = useState(false);
  const [unreadTicketCount, setUnreadTicketCount] = useState(0);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [exportHistoryOpen, setExportHistoryOpen] = useState(false);
  const [importCurlOpen, setImportCurlOpen] = useState(false);
  const [environmentsOpen, setEnvironmentsOpen] = useState(false);
  const [collectionsTransferOpen, setCollectionsTransferOpen] = useState(false);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [displayName, setDisplayName] = useState('User');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [theme, setThemeState] = useState<ThemeMode>('dark');
  const [rateLimitedUsername, setRateLimitedUsername] = useState<string | null>(null);
  const [historyRailOpen, setHistoryRailOpen] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState(280);
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  const [workView, setWorkView] = useState<WorkView>('Request');
  const [pageView, setPageView] = useState<PageView>('workbench');
  const [compareIncomingLeft, setCompareIncomingLeft] = useState<string | null>(null);
  const [compareIncomingRight, setCompareIncomingRight] = useState<string | null>(null);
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
  const {
    busy,
    response,
    setResponse,
    requestError,
    setRequestError,
    copied,
    curlCopied,
    sendRequest: runProxyRequest,
    cancelRequest,
    copyAsCurl: copyRequestAsCurl,
    copyResponse,
    downloadResponse,
  } = useRequestRunner();
  const { environments, loadEnvironments, selectActiveEnvironment, clearEnvironments } = useEnvironments(setRequestError);
  const {
    history,
    setHistory,
    filteredHistory,
    query,
    setQuery,
    selectedHistoryId,
    setSelectedHistoryId,
    selectedHistoryTruncated,
    setSelectedHistoryTruncated,
    loadHistory,
    prependHistory,
    clearHistoryState,
  } = useHistory();
  const {
    workspaceId,
    savedRequests,
    collections,
    savedQuery,
    setSavedQuery,
    loadSavedData,
    moveSaved,
    duplicateSaved,
    reorderCollections,
    reorderRequests,
  } = useSavedRequests(setRequestError);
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
        const payload = (await result.json()) as {
          authenticated?: boolean;
          displayName?: string;
          user?: { id?: string; role?: string; features?: FeatureKey[]; theme?: ThemeMode };
        };
        if (active) {
          setAuthenticated(payload.authenticated === true);
          if (payload.authenticated === true && payload.displayName) setDisplayName(payload.displayName);
          if (payload.authenticated === true) {
            setThemeState(payload.user?.theme === 'light' ? 'light' : 'dark');
            const role = payload.user?.role === 'admin' ? 'admin' : 'user';
            const features: FeatureKey[] = role === 'admin'
              ? [...ALL_FEATURES]
              : Array.isArray(payload.user?.features)
                ? payload.user.features
                : [...ALL_FEATURES];
            setCurrentUserId(typeof payload.user?.id === 'string' ? payload.user.id : null);
            setUserRole(role);
            setUserFeatures(features);
            if (features.length > 0) {
              setPageView((current) => (features.includes(current) ? current : features[0]!));
            }
            if (features.includes('workbench')) {
              void loadHistory();
              void loadSavedData();
              void loadEnvironments();
            }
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

  const loadUnreadTickets = () => {
    void fetch('/api/tickets/unread-count', { cache: 'no-store', headers: { 'X-Apiman-Client': 'local-ui' } })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { count?: number };
        if (typeof data.count === 'number') setUnreadTicketCount(data.count);
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    if (!authenticated) {
      setUnreadTicketCount(0);
      return;
    }
    loadUnreadTickets();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') loadUnreadTickets();
    }, 30_000);
    return () => clearInterval(timer);
  }, [authenticated]);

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
        if (document.querySelector('[data-apiman-modal="true"]')) return;
        setHistoryDrawerOpen(false);
        setAccountMenuOpen(false);
        setUsersDialogOpen(false);
        setFeatureAccessOpen(false);
        setAuditDialogOpen(false);
        setTicketsDialogOpen(false);
        setChangePasswordOpen(false);
        setExportHistoryOpen(false);
        setImportCurlOpen(false);
        setEnvironmentsOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [authenticated]);

  function changeUrl(value: string) {
    setUrl(value);
    setParams((rows) => paramsFromUrl(value, rows));
  }

  function changeParams(rows: KeyValueRow[]) {
    setParams(rows);
    setUrl((current) => urlWithParams(current, rows));
  }

  function replaceRequestBody(value: string) {
    setRequestBody(value);
    const view = bodyEditorRef.current?.view;
    if (view && view.state.doc.toString() !== value) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } });
    }
  }

  function beautifyBody() {
    if (!requestBody.trim()) return;
    try {
      const formatted = JSON.stringify(JSON.parse(requestBody) as unknown, null, 2);
      const view = bodyEditorRef.current?.view;
      if (view) {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: formatted },
          annotations: isolateHistory.of('full'),
        });
      } else {
        setRequestBody(formatted);
      }
      setBodyFormatError('');
    } catch (error) {
      setBodyFormatError(`Invalid JSON: ${error instanceof Error ? error.message : 'could not parse body'}`);
    }
  }

  function handleImportCurl(parsed: ParsedCurlRequest) {
    setMethod(parsed.method);
    setUrl(parsed.url);
    setParams(paramsFromUrl(parsed.url, []));
    setHeaders(parsed.headers);
    setAuth(parsed.auth);
    setAuthDecryptError(false);
    replaceRequestBody(parsed.body);
    setSelectedHistoryId(null);
    setLoadedSavedRequestId(null);
    setLoadedSavedName('');
    setLoadedSavedSnapshot('');
    setRequestError('');
    setWorkView('Request');
  }

  function copyAsCurl() {
    void copyRequestAsCurl({ method, url, headers, auth, body: requestBody });
  }

  function requestFingerprint(values = { method, url, headers, auth, body: requestBody, allowPrivateNetwork }) {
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
      const nextAuth = isRecord(payload.auth) && typeof payload.auth.type === 'string' ? payload.auth as ProxyAuthConfig : { type: 'none' as const };
      setMethod(nextMethod); setUrl(payload.url); setParams(paramsFromUrl(payload.url, [])); setHeaders(restoredHeaders);
      setAuth(nextAuth); setAuthDecryptError(payload.authDecryptError === true);
      replaceRequestBody(nextBody); setAllowPrivateNetwork(nextPrivate); setResponse(null); setRequestError('');
      setLoadedSavedRequestId(id); setLoadedSavedName(typeof payload.name === 'string' ? payload.name : '');
      setLoadedSavedSnapshot(requestFingerprint({ method: nextMethod, url: payload.url, headers: restoredHeaders, auth: nextAuth, body: nextBody, allowPrivateNetwork: nextPrivate }));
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
    const payload = { name: requestName, method, url, headers, auth, body: requestBody, allowPrivateNetwork };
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
      const nextAuth = isRecord(payload.auth) && typeof payload.auth.type === 'string' ? payload.auth as ProxyAuthConfig : { type: 'none' as const };
      const restored: HistoryItem = { ...item, method: payload.method as HttpMethod, url: String(payload.url), headers: restoredHeaders, auth: nextAuth, body: typeof payload.body === 'string' ? payload.body : '', allowPrivateNetwork: payload.allowPrivateNetwork === 1 || payload.allowPrivateNetwork === true, response: readProxyResponse(payload.response), responseBodyTruncated: payload.responseBodyTruncated === 1 };
      setMethod(restored.method); setUrl(restored.url); setParams(paramsFromUrl(restored.url, [])); setHeaders(restored.headers ?? []);
      setAuth(nextAuth); setAuthDecryptError(payload.authDecryptError === true);
      replaceRequestBody(restored.body ?? ''); setAllowPrivateNetwork(restored.allowPrivateNetwork ?? false);
      setResponse(restored.response ?? null); setSelectedHistoryTruncated(restored.responseBodyTruncated ?? false);
      setRequestError(''); setSelectedHistoryId(restored.id); setLoadedSavedRequestId(null); setHistoryDrawerOpen(false); setWorkView('Response');
    } catch (error) { setRequestError(error instanceof Error ? error.message : 'Could not load this history entry.'); }
  }

  function confirmDiscardIfDirty(action: () => void) {
    if (!hasUnsavedChanges) {
      action();
      return;
    }
    setConfirmDialog({
      title: 'Discard unsaved changes?',
      description: 'Your current request has unsaved edits. Continuing will replace them.',
      confirmLabel: 'Discard changes',
      tone: 'danger',
      onConfirm: async () => {
        action();
      },
    });
  }

  function startNewRequest() {
    confirmDiscardIfDirty(() => {
      setMethod('GET'); setUrl(DEFAULT_URL); setParams([]); setHeaders(defaultHeaders()); setAuth({ type: 'none' }); setAuthDecryptError(false); replaceRequestBody('');
      setResponse(null); setRequestError(''); setSelectedHistoryId(null);
      setLoadedSavedRequestId(null); setLoadedSavedName(''); setLoadedSavedSnapshot('');
      setRequestTab('Params'); setWorkView('Request'); urlInputRef.current?.focus();
    });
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
        headers: { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' },
        body: JSON.stringify({ username: loginUsername, password: loginPassword }),
      });
      const payload = (await result.json()) as { authenticated?: boolean; error?: string };
      if (!result.ok || payload.authenticated !== true) {
        if (result.status === 429) setRateLimitedUsername(normalizedUsername);
        throw new Error(payload.error ?? `Sign-in failed (${result.status}).`);
      }
      setRateLimitedUsername(null);
      const refreshedSession = await fetch('/api/auth/session', { cache: 'no-store' });
      const refreshedPayload = (await refreshedSession.json()) as { authenticated?: boolean };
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
      const result = await fetch('/api/auth/logout', { method: 'POST', headers: { 'X-Apiman-Client': 'local-ui' } });
      if (!result.ok) throw new Error('Could not sign out. Please try again.');
      setAuthenticated(false); setCurrentUserId(null); setDisplayName('User'); setAccountMenuOpen(false);
      setResponse(null); clearHistoryState(); setUrl(''); setParams([]); setHeaders([]);
      setAuth({ type: 'none' }); setAuthDecryptError(false); clearEnvironments();
      replaceRequestBody(''); setMethod('GET');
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
        clearHistoryState();
      },
    });
  }

  function sendRequest() {
    void runProxyRequest({
      method,
      url,
      headers,
      auth,
      body: requestBody,
      allowPrivateNetwork,
      savedRequestId: loadedSavedRequestId,
      onUnauthorized: () => setAuthenticated(false),
      onHistoryCreated: prependHistory,
      onHistorySelected: setSelectedHistoryId,
      onHistoryTruncated: setSelectedHistoryTruncated,
      onWorkViewChange: setWorkView,
    });
  }

  useEffect(() => {
    sendRef.current = sendRequest;
    saveRef.current = () => { void saveRequest(); };
    beautifyRef.current = () => { if (requestTab !== 'Body') return; setWorkView('Request'); beautifyBody(); };
  });

  function clearRequestTab(tab: RequestTab) {
    if (tab === 'Params') changeParams([]);
    else if (tab === 'Headers') setHeaders([]);
    else if (tab === 'Auth') { setAuth({ type: 'none' }); setAuthDecryptError(false); }
    else replaceRequestBody('');
  }

  const responseBody = response ? prettyBody(response.body) : '';

  useEffect(() => {
    document.documentElement.dataset.theme = authenticated ? theme : 'dark';
  }, [authenticated, theme]);

  function setTheme(next: ThemeMode) {
    setThemeState(next);
    void fetch('/api/account/theme', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' },
      body: JSON.stringify({ theme: next }),
    }).catch(() => { /* keep local visual toggle; next session reload reflects server state */ });
  }

  function toggleTheme() {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }

  if (!sessionChecked) {
    return <div className="app-shell grid min-h-dvh place-items-center text-sm text-slate-300">Checking sign-in session…</div>;
  }

  if (!authenticated) {
    const rateLimited = rateLimitedUsername !== null && loginUsername.trim().toLowerCase() === rateLimitedUsername;
    return <LoginScreen username={loginUsername} password={loginPassword} error={loginError} busy={loginBusy} rateLimited={rateLimited} onUsernameChange={setLoginUsername} onPasswordChange={setLoginPassword} onSubmit={signIn} />;
  }

  const historyPanelProps = { items: filteredHistory, total: history.length, query, selectedId: selectedHistoryId, onQueryChange: setQuery, onSelect: (item: HistoryItem) => confirmDiscardIfDirty(() => { void restoreRequest(item); }), onExport: () => setExportHistoryOpen(true), onClear: () => { void clearHistory(); }, onDelete: (id: string) => { void deleteHistory(id); } };
  const savedPanelProps = { requests: savedRequests, collections, query: savedQuery, onQueryChange: setSavedQuery, selectedId: loadedSavedRequestId, onSelect: (id: string) => confirmDiscardIfDirty(() => { void restoreSavedRequest(id); }), onDuplicate: (id: string) => { void duplicateSaved(id); }, onDelete: (id: string) => { void deleteSaved(id); }, onMove: (id: string, collectionId: string | null) => { void moveSaved(id, collectionId); }, onReorderCollections: (orderedIds: string[]) => { void reorderCollections(orderedIds); }, onReorderRequests: (collectionId: string | null, orderedIds: string[]) => { void reorderRequests(collectionId, orderedIds); }, onRenameCollection: (id: string) => { void renameCollection(id); }, onDeleteCollection: (id: string) => { void deleteCollection(id); }, onAddCollection: () => { void addCollection(); }, onTransfer: () => setCollectionsTransferOpen(true) };
  const historyVisible = isWide ? historyRailOpen : historyDrawerOpen;

  const allowedViews: PageView[] = userRole === 'admin' ? [...ALL_FEATURES] : userFeatures;
  const hasWorkbench = allowedViews.includes('workbench');
  const hasRunner = allowedViews.includes('runner');
  const hasLoadTest = allowedViews.includes('loadtest');
  const hasMonitors = allowedViews.includes('monitors');
  const hasSoap = allowedViews.includes('soap');
  const hasDocs = allowedViews.includes('docs');
  const hasMocks = allowedViews.includes('mocks');
  const hasCompare = allowedViews.includes('compare');
  const hasWebToken = allowedViews.includes('webtoken');

  return (
    <ThemeProvider value={{ theme, setTheme, toggleTheme }}>
    <div className="app-shell flex h-dvh flex-col overflow-hidden text-slate-100">
      <AppHeader
        isWide={isWide}
        historyVisible={historyVisible}
        onToggleHistory={toggleHistory}
        pageView={pageView}
        allowedViews={allowedViews}
        onPageViewChange={setPageView}
        displayName={displayName}
        isAdmin={userRole === 'admin'}
        accountMenuOpen={accountMenuOpen}
        onAccountMenuOpenChange={setAccountMenuOpen}
        onOpenUsers={() => setUsersDialogOpen(true)}
        onOpenFeatureAccess={() => setFeatureAccessOpen(true)}
        onOpenAudit={() => setAuditDialogOpen(true)}
        onOpenTickets={() => setTicketsDialogOpen(true)}
        unreadTicketCount={unreadTicketCount}
        onOpenChangePassword={() => setChangePasswordOpen(true)}
        onSignOut={() => void signOut()}
      />

      {allowedViews.length === 0 ? (
        <main className="grid flex-1 place-items-center p-6 text-center">
          <div className="panel max-w-md p-6">
            <h1 className="text-base font-semibold text-slate-100">No features enabled</h1>
            <p className="mt-2 text-sm text-slate-400">
              No features are enabled for your account. Contact an administrator to request access.
            </p>
          </div>
        </main>
      ) : (
        <>
          {hasWorkbench && (
      <div className={`min-h-0 flex-1 ${pageView === 'workbench' ? 'flex' : 'hidden'}`}>
        {isWide && historyRailOpen && (
          <>
            <aside
              id="history-rail"
              aria-label="Request history"
              style={{ width: `${sidebarWidth}px` }}
              className="sidebar flex shrink-0 flex-col"
            >
              <RailTabs active={railTab} onChange={setRailTab} />
              {railTab === 'History' ? <HistoryPanel {...historyPanelProps} /> : <SavedPanel {...savedPanelProps} />}
            </aside>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize request sidebar"
              aria-valuenow={sidebarWidth}
              aria-valuemin={220}
              aria-valuemax={520}
              tabIndex={0}
              title="Drag to resize sidebar (or use Left/Right arrow keys)"
              onPointerDown={(event) => {
                event.preventDefault();
                const startX = event.clientX;
                const startWidth = sidebarWidth;
                const onMove = (moveEvent: PointerEvent) => {
                  const next = Math.min(520, Math.max(220, startWidth + (moveEvent.clientX - startX)));
                  setSidebarWidth(next);
                };
                const onUp = () => {
                  window.removeEventListener('pointermove', onMove);
                  window.removeEventListener('pointerup', onUp);
                  document.body.style.cursor = '';
                  document.body.style.userSelect = '';
                };
                document.body.style.cursor = 'col-resize';
                document.body.style.userSelect = 'none';
                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', onUp);
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowLeft') {
                  event.preventDefault();
                  setSidebarWidth((w) => Math.max(220, w - 16));
                } else if (event.key === 'ArrowRight') {
                  event.preventDefault();
                  setSidebarWidth((w) => Math.min(520, w + 16));
                } else if (event.key === 'Home') {
                  event.preventDefault();
                  setSidebarWidth(220);
                } else if (event.key === 'End') {
                  event.preventDefault();
                  setSidebarWidth(520);
                }
              }}
              className="w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-sky-400/50 focus-visible:bg-sky-400 focus-visible:outline-none"
            />
          </>
        )}

        {!isWide && historyDrawerOpen && (
          <div className="fixed inset-0 z-40 flex">
            <button type="button" aria-label="Close history" tabIndex={-1} className="absolute inset-0 bg-black/60" onClick={() => setHistoryDrawerOpen(false)} />
            <aside id="history-drawer" role="dialog" aria-modal="true" aria-label="Request history" className="sidebar drawer relative flex h-full w-[min(300px,86vw)] flex-col">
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
                <select id="method-select" value={method} onChange={(event) => setMethod(event.target.value as HttpMethod)} className={`method-select h-11 w-full appearance-none rounded-lg px-3 pr-8 text-sm font-bold ring-1 ${methodStyles[method]}`}>
                  {methods.map((item) => <option key={item} value={item} className="bg-slate-900 text-slate-200">{item}</option>)}
                </select>
                <ChevronDown size={16} aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-300" />
              </div>
              <div className="url-field flex h-11 min-w-0 flex-1 basis-[180px] items-center rounded-lg px-3">
                <TemplateInput
                  ref={urlInputRef}
                  value={url}
                  onChange={(event) => changeUrl(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) void sendRequest(); }}
                  placeholder="https://api.example.com/resource"
                  aria-label="Request URL"
                  inputMode="url"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                />
              </div>
              {busy ? (
                <button type="button" onClick={cancelRequest} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-rose-400/40 bg-rose-500/20 px-5 text-sm font-semibold text-rose-100 transition hover:bg-rose-500/30 sm:w-auto">
                  <X size={18} aria-hidden="true" /> Cancel
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!hasRequestUrl}
                  title={hasRequestUrl ? `Send request (${isMac ? '⌘' : 'Ctrl'}+Enter)` : 'Enter a request URL to send'}
                  onClick={() => void sendRequest()}
                  aria-keyshortcuts="Control+Enter Meta+Enter"
                  className="send-button flex h-11 w-full items-center justify-center gap-2 rounded-lg px-5 text-sm font-semibold text-white disabled:!cursor-not-allowed disabled:opacity-45 sm:w-auto"
                >
                  <Send size={18} aria-hidden="true" /> Send
                  <kbd className="hidden rounded border border-white/25 px-1.5 py-0.5 font-sans text-[11px] font-medium text-white/80 lg:inline">{sendShortcutLabel}</kbd>
                </button>
              )}
            </div>
            <RequestToolbar
              environments={environments}
              onSelectEnvironment={(envId) => void selectActiveEnvironment(envId)}
              onManageEnvironments={() => setEnvironmentsOpen(true)}
              onImportCurl={() => setImportCurlOpen(true)}
              onCopyCurl={() => void copyAsCurl()}
              canCopyCurl={hasRequestUrl}
              curlCopied={curlCopied}
              onNewRequest={startNewRequest}
              onSave={() => void saveRequest()}
              canSave={canSave}
              saveBusy={saveBusy}
              saveTitle={saveButtonTitle}
              isUpdate={loadedSavedRequestId !== null}
              onOpenAssertions={() => setAssertionsDialogOpen(true)}
              hasUnsavedChanges={hasUnsavedChanges}
              allowPrivateNetwork={allowPrivateNetwork}
              onAllowPrivateNetworkChange={setAllowPrivateNetwork}
            />
          </section>

          <div className="segmented lg:hidden" role="group" aria-label="Workbench view">
            {(['Request', 'Response'] as WorkView[]).map((view) => (
              <button key={view} type="button" aria-pressed={workView === view} className={`segmented-option ${workView === view ? 'segmented-active' : ''}`} onClick={() => setWorkView(view)}>
                {view}
                {view === 'Response' && response && <span className={`ml-1.5 rounded px-1.5 py-0.5 text-xs ring-1 ${statusMeta(response.status).className}`}>{response.status}</span>}
                {view === 'Response' && busy && <span className="spinner ml-1.5 !h-3 !w-3" aria-hidden="true" />}
              </button>
            ))}
          </div>

          <div className="grid min-h-[320px] flex-1 grid-rows-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,38fr)_minmax(0,62fr)]">
            <RequestEditorPane
              workView={workView}
              requestTab={requestTab}
              onRequestTabChange={setRequestTab}
              params={params}
              onParamsChange={changeParams}
              headers={headers}
              onHeadersChange={setHeaders}
              focusRowId={focusRowId}
              onAddRow={addRow}
              auth={auth}
              authDecryptError={authDecryptError}
              onAuthChange={(next) => { setAuth(next); setAuthDecryptError(false); }}
              requestBody={requestBody}
              bodyFormatError={bodyFormatError}
              bodyEditorRef={bodyEditorRef}
              onBodyChange={(value) => { setRequestBody(value); setBodyFormatError(''); }}
              onBeautify={beautifyBody}
              onClearTab={clearRequestTab}
            />

            <ResponsePane
              workView={workView}
              busy={busy}
              response={response}
              responseTab={responseTab}
              responseBody={responseBody}
              requestError={requestError}
              copied={copied}
              selectedHistoryTruncated={selectedHistoryTruncated}
              onTabChange={setResponseTab}
              onCompare={() => { setCompareIncomingLeft(responseBody); setPageView('compare'); }}
              onOpenSnapshots={loadedSavedRequestId ? () => setSnapshotsModalOpen(true) : undefined}
              onDownload={downloadResponse}
              onCopy={() => void copyResponse()}
              onClear={() => { setResponse(null); setRequestError(''); setSelectedHistoryId(null); }}
            />
          </div>
        </main>
      </div>
          )}

      {hasRunner && (
        <div className={`min-h-0 flex-1 ${pageView === 'runner' ? 'flex' : 'hidden'}`}>
          <RunnerView active={pageView === 'runner'} />
        </div>
      )}

      {hasLoadTest && (
        <div className={`min-h-0 flex-1 ${pageView === 'loadtest' ? 'flex' : 'hidden'}`}>
          <Suspense fallback={viewFallback}>
            <LoadTestView active={pageView === 'loadtest'} />
          </Suspense>
        </div>
      )}

      {hasMonitors && (
        <div className={`min-h-0 flex-1 ${pageView === 'monitors' ? 'flex' : 'hidden'}`}>
          <Suspense fallback={viewFallback}>
            <MonitorsView active={pageView === 'monitors'} />
          </Suspense>
        </div>
      )}

      {hasSoap && (
        <div className={`min-h-0 flex-1 ${pageView === 'soap' ? 'flex' : 'hidden'}`}>
          <Suspense fallback={viewFallback}>
            <SoapXmlView
              hasCompare={hasCompare}
              onCompare={(leftBody) => {
                setCompareIncomingLeft(leftBody);
                setPageView('compare');
              }}
              onDiffSnapshot={(baselineBody, currentBody) => {
                setCompareIncomingLeft(baselineBody);
                setCompareIncomingRight(currentBody);
                setPageView('compare');
              }}
            />
          </Suspense>
        </div>
      )}

      {hasMocks && (
        <div className={`min-h-0 flex-1 ${pageView === 'mocks' ? 'flex' : 'hidden'}`}>
          <MocksView
            active={pageView === 'mocks'}
            hasWorkbench={hasWorkbench}
            onTestInWorkbench={(mockMethod, mockUrl) => {
              if (!hasWorkbench) return;
              setMethod(mockMethod);
              changeUrl(mockUrl);
              setAllowPrivateNetwork(true);
              setResponse(null);
              setRequestError('');
              setPageView('workbench');
            }}
          />
        </div>
      )}

      {hasCompare && (
        <div className={`min-h-0 flex-1 ${pageView === 'compare' ? 'flex' : 'hidden'}`}>
          <Suspense fallback={viewFallback}>
            <CompareView
              incomingLeft={compareIncomingLeft}
              incomingRight={compareIncomingRight}
              onConsumeIncomingLeft={() => setCompareIncomingLeft(null)}
              onConsumeIncomingRight={() => setCompareIncomingRight(null)}
            />
          </Suspense>
        </div>
      )}

      {hasWebToken && (
        <div className={`min-h-0 flex-1 ${pageView === 'webtoken' ? 'flex' : 'hidden'}`}>
          <Suspense fallback={viewFallback}>
            <WebTokenView />
          </Suspense>
        </div>
      )}

      {hasDocs && (
        <div className={`min-h-0 flex-1 ${pageView === 'docs' ? 'flex' : 'hidden'}`}>
          <Suspense fallback={viewFallback}>
            <DocsView
              hasWorkbench={hasWorkbench}
              hasSoap={hasSoap}
              onOpenRestRequest={(requestId) => {
                if (!hasWorkbench) return;
                setPageView('workbench');
                void restoreSavedRequest(requestId);
              }}
              onOpenSoapRequest={() => {
                if (!hasSoap) return;
                setPageView('soap');
              }}
            />
          </Suspense>
        </div>
      )}
        </>
      )}

      {usersDialogOpen && <UsersDialog currentUserId={currentUserId} onClose={() => setUsersDialogOpen(false)} />}
      {featureAccessOpen && <FeatureAccessDialog currentUserId={currentUserId} onClose={() => setFeatureAccessOpen(false)} />}
      {auditDialogOpen && <AuditLogDialog onClose={() => setAuditDialogOpen(false)} />}
      {assertionsDialogOpen && loadedSavedRequestId && (
        <AssertionsDialog
          requestId={loadedSavedRequestId}
          requestName={loadedSavedName || 'Saved request'}
          onClose={() => setAssertionsDialogOpen(false)}
        />
      )}
      {snapshotsModalOpen && loadedSavedRequestId && (
        <SnapshotsModal
          requestId={loadedSavedRequestId}
          requestName={loadedSavedName || 'Saved request'}
          currentResponse={response}
          onDiffSnapshot={(baselineBody, currentBody) => {
            setSnapshotsModalOpen(false);
            setCompareIncomingLeft(prettyBody(baselineBody));
            setCompareIncomingRight(prettyBody(currentBody));
            setPageView('compare');
          }}
          onClose={() => setSnapshotsModalOpen(false)}
        />
      )}
      {ticketsDialogOpen && (
        <TicketsDialog
          isAdmin={userRole === 'admin'}
          onUnreadChanged={loadUnreadTickets}
          onClose={() => {
            setTicketsDialogOpen(false);
            loadUnreadTickets();
          }}
        />
      )}
      {changePasswordOpen && <ChangePasswordDialog onClose={() => setChangePasswordOpen(false)} />}
      {exportHistoryOpen && <ExportHistoryModal count={history.length} onClose={() => setExportHistoryOpen(false)} />}
      {importCurlOpen && <ImportCurlModal onImport={handleImportCurl} onClose={() => setImportCurlOpen(false)} />}
      {environmentsOpen && <EnvironmentsDialog onChanged={() => void loadEnvironments()} onClose={() => setEnvironmentsOpen(false)} />}
      {collectionsTransferOpen && <CollectionsTransferModal workspaceId={workspaceId} onImported={loadSavedData} onClose={() => setCollectionsTransferOpen(false)} />}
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
          void confirmDialog.onConfirm().finally(() => { setConfirmBusy(false); setConfirmDialog(null); });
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
          void promptDialog.onSubmit(value).finally(() => { setPromptBusy(false); setPromptDialog(null); });
        }}
      />
    </div>
    </ThemeProvider>
  );
}

export default App;
