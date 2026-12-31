import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { xml } from '@codemirror/lang-xml';
import {
  AlignLeft,
  Camera,
  Check,
  Code2,
  Copy,
  Download,
  FileDown,
  FilePlus2,
  GitCompareArrows,
  PanelLeft,
  Plus,
  Replace,
  Save,
  Search,
  Send,
  WrapText,
  X,
} from 'lucide-react';
import type { KeyValueRow, ProxyAuthConfig, ProxyResponse, SavedCollection } from '../types';
import { editorSearchExtension, lineWrappingExtension, openEditorSearch } from '../utils/editorSearch';
import { formatSize, isMac, newRow, readProxyResponse, statusMeta } from '../utils/http';
import { AuthEditor } from './AuthEditor';
import { ExportHistoryModal } from './ExportHistoryModal';
import { useTheme } from '../theme';
import { ConfirmModal, ModalFrame, PromptModal } from './Modal';
import { SoapSidebar, type SoapHistorySummary, type SoapSavedSummary } from './soap/SoapSidebar';
import { RailResizeHandle } from './rail/RailPrimitives';
import { SoapSnapshotsModal } from './soap/SoapSnapshotsModal';
import { KeyValueEditor, PrivateNetworkControl } from './ui';

const XML_EXT = [xml(), editorSearchExtension];
const XML_WRAP_EXT = [xml(), editorSearchExtension, lineWrappingExtension];
const UI_HEADERS = { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' } as const;

const DEFAULT_ENVELOPE =
  '<?xml version="1.0" encoding="utf-8"?>\n<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">\n  <soap:Body>\n  </soap:Body>\n</soap:Envelope>';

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

function buildSoapFingerprint(values: {
  method: 'GET' | 'POST';
  url: string;
  wsdlUrl: string;
  headers: KeyValueRow[];
  auth: ProxyAuthConfig;
  body: string;
  allowPrivateNetwork: boolean;
}): string {
  return JSON.stringify({
    method: values.method,
    url: values.url.trim(),
    wsdlUrl: values.wsdlUrl.trim(),
    headers: values.headers.map((h) => ({ key: h.key, value: h.value, enabled: h.enabled })),
    auth: values.auth,
    body: values.body,
    allowPrivateNetwork: values.allowPrivateNetwork,
  });
}

function deriveSoapName(rawUrl: string): string {
  try {
    const u = new URL(rawUrl.trim());
    const seg = u.pathname.split('/').filter(Boolean).pop();
    if (seg) return `SOAP ${seg}`.slice(0, 120);
    return `SOAP ${u.host}`.slice(0, 120);
  } catch {
    return 'SOAP Request';
  }
}

export function SoapXmlView({
  hasCompare,
  onCompare,
  onDiffSnapshot,
}: {
  hasCompare: boolean;
  onCompare: (leftBody: string) => void;
  onDiffSnapshot: (baselineBody: string, currentBody: string) => void;
}) {
  const { theme } = useTheme();
  const reqEditorRef = useRef<ReactCodeMirrorRef | null>(null);
  const resEditorRef = useRef<ReactCodeMirrorRef | null>(null);
  const wsdlCloseBtnRef = useRef<HTMLButtonElement>(null);

  const [railTab, setRailTab] = useState<'History' | 'Saved'>('History');
  const [sidebarWidth, setSidebarWidth] = useState(280);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState<SoapHistorySummary[]>([]);
  const [savedItems, setSavedItems] = useState<SoapSavedSummary[]>([]);
  const [collections, setCollections] = useState<SavedCollection[]>([]);
  const [railLoading, setRailLoading] = useState(true);
  const [selectedHistoryId, setSelectedHistoryId] = useState<string | null>(null);
  const [loadedSavedId, setLoadedSavedId] = useState<string | null>(null);
  const [loadedSavedName, setLoadedSavedName] = useState('');
  const [loadedSnapshot, setLoadedSnapshot] = useState('');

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
  const [authDecryptError, setAuthDecryptError] = useState(false);
  const [body, setBody] = useState(DEFAULT_ENVELOPE);
  const [wrapReq, setWrapReq] = useState(true);
  const [wrapRes, setWrapRes] = useState(false);
  const [showRawRes, setShowRawRes] = useState(false);

  const [busy, setBusy] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [requestError, setRequestError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [response, setResponse] = useState<ProxyResponse | null>(null);
  const [responseTruncated, setResponseTruncated] = useState(false);
  const [copied, setCopied] = useState(false);
  const [snapshotsOpen, setSnapshotsOpen] = useState(false);

  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [exportHistoryOpen, setExportHistoryOpen] = useState(false);
  const [pendingDeleteSaved, setPendingDeleteSaved] = useState<SoapSavedSummary | null>(null);
  const [pendingDeleteCollection, setPendingDeleteCollection] = useState<SavedCollection | null>(null);
  const [collectionPrompt, setCollectionPrompt] = useState<{
    title: string;
    initialValue?: string;
    submitLabel: string;
    onSubmit: (name: string) => Promise<void>;
  } | null>(null);
  const [promptBusy, setPromptBusy] = useState(false);

  const reqExtensions = useMemo(() => (wrapReq ? XML_WRAP_EXT : XML_EXT), [wrapReq]);
  const resExtensions = useMemo(() => (wrapRes ? XML_WRAP_EXT : XML_EXT), [wrapRes]);
  const displayedResBody = useMemo(
    () => (response ? (showRawRes ? response.body : formatXml(response.body)) : ''),
    [response, showRawRes],
  );

  const currentFingerprint = useMemo(
    () => buildSoapFingerprint({ method, url, wsdlUrl, headers, auth, body, allowPrivateNetwork }),
    [method, url, wsdlUrl, headers, auth, body, allowPrivateNetwork],
  );
  const hasUrl = url.trim().length > 0;
  const hasUnsavedChanges = loadedSavedId !== null && loadedSnapshot !== currentFingerprint;
  const canSave = loadedSavedId !== null
    ? hasUnsavedChanges && hasUrl && !saveBusy
    : hasUrl && !saveBusy;

  const loadSidebarData = useCallback(async () => {
    setRailLoading(true);
    try {
      const [hRes, sRes, cRes] = await Promise.all([
        fetch('/api/soap/history', { cache: 'no-store', headers: { 'X-Apiman-Client': 'local-ui' } }),
        fetch('/api/soap/saved', { cache: 'no-store', headers: { 'X-Apiman-Client': 'local-ui' } }),
        fetch('/api/soap/collections', { cache: 'no-store', headers: { 'X-Apiman-Client': 'local-ui' } }),
      ]);
      if (hRes.ok) {
        const hData = (await hRes.json()) as { items?: SoapHistorySummary[] };
        setHistoryItems(hData.items ?? []);
      }
      if (sRes.ok) {
        const sData = (await sRes.json()) as { items?: SoapSavedSummary[] };
        setSavedItems(sData.items ?? []);
      }
      if (cRes.ok) {
        const cData = (await cRes.json()) as { items?: SavedCollection[] };
        setCollections(cData.items ?? []);
      }
    } catch {
      /* ignore transient fetch errors */
    } finally {
      setRailLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSidebarData();
  }, [loadSidebarData]);

  function startNewRequest() {
    setMethod('POST');
    setUrl('');
    setWsdlUrl('');
    setHeaders([{ ...newRow(), key: 'Content-Type', value: 'text/xml; charset=utf-8', enabled: true }]);
    setAuth({ type: 'none' });
    setAuthDecryptError(false);
    setBody(DEFAULT_ENVELOPE);
    setAllowPrivateNetwork(false);
    setResponse(null);
    setResponseTruncated(false);
    setRequestError('');
    setStatusMsg('');
    setSelectedHistoryId(null);
    setLoadedSavedId(null);
    setLoadedSavedName('');
    setLoadedSnapshot('');
  }

  async function restoreHistory(id: string) {
    setRequestError('');
    try {
      const res = await fetch(`/api/soap/history/${encodeURIComponent(id)}`, {
        cache: 'no-store',
        headers: { 'X-Apiman-Client': 'local-ui' },
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Could not load SOAP history entry.');
      const nextHeaders = Array.isArray(data.headers)
        ? data.headers.flatMap((h) =>
            h && typeof h === 'object' && 'key' in h && 'value' in h && 'enabled' in h
              ? [{ id: crypto.randomUUID(), key: String(h.key), value: String(h.value), enabled: Boolean(h.enabled) }]
              : [],
          )
        : [];
      setMethod(data.method === 'GET' ? 'GET' : 'POST');
      setUrl(typeof data.url === 'string' ? data.url : '');
      setWsdlUrl(typeof data.wsdlUrl === 'string' ? data.wsdlUrl : '');
      setHeaders(nextHeaders);
      setAuth((data.auth && typeof data.auth === 'object' ? data.auth : { type: 'none' }) as ProxyAuthConfig);
      setAuthDecryptError(data.authDecryptError === true);
      setBody(typeof data.body === 'string' ? data.body : '');
      setAllowPrivateNetwork(data.allowPrivateNetwork === true);
      setResponse(data.response && typeof data.response === 'object' ? readProxyResponse(data.response as Record<string, unknown>) : null);
      setResponseTruncated(data.responseBodyTruncated === true);
      setSelectedHistoryId(id);
      setLoadedSavedId(null);
      setLoadedSavedName('');
      setLoadedSnapshot('');
      setSidebarOpen(false);
    } catch (cause) {
      setRequestError(cause instanceof Error ? cause.message : 'Could not load SOAP history entry.');
    }
  }

  async function restoreSaved(id: string) {
    setRequestError('');
    try {
      const res = await fetch(`/api/soap/saved/${encodeURIComponent(id)}`, {
        cache: 'no-store',
        headers: { 'X-Apiman-Client': 'local-ui' },
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Could not load saved SOAP request.');
      const nextMethod: 'GET' | 'POST' = data.method === 'GET' ? 'GET' : 'POST';
      const nextUrl = typeof data.url === 'string' ? data.url : '';
      const nextWsdlUrl = typeof data.wsdlUrl === 'string' ? data.wsdlUrl : '';
      const nextHeaders = Array.isArray(data.headers)
        ? data.headers.flatMap((h) =>
            h && typeof h === 'object' && 'key' in h && 'value' in h && 'enabled' in h
              ? [{ id: crypto.randomUUID(), key: String(h.key), value: String(h.value), enabled: Boolean(h.enabled) }]
              : [],
          )
        : [];
      const nextAuth = (data.auth && typeof data.auth === 'object' ? data.auth : { type: 'none' }) as ProxyAuthConfig;
      const nextBody = typeof data.body === 'string' ? data.body : '';
      const nextPrivate = data.allowPrivateNetwork === true;
      setMethod(nextMethod);
      setUrl(nextUrl);
      setWsdlUrl(nextWsdlUrl);
      setHeaders(nextHeaders);
      setAuth(nextAuth);
      setAuthDecryptError(data.authDecryptError === true);
      setBody(nextBody);
      setAllowPrivateNetwork(nextPrivate);
      setResponse(null);
      setResponseTruncated(false);
      setSelectedHistoryId(null);
      setLoadedSavedId(id);
      setLoadedSavedName(typeof data.name === 'string' ? data.name : 'SOAP Request');
      setLoadedSnapshot(
        buildSoapFingerprint({
          method: nextMethod,
          url: nextUrl,
          wsdlUrl: nextWsdlUrl,
          headers: nextHeaders,
          auth: nextAuth,
          body: nextBody,
          allowPrivateNetwork: nextPrivate,
        }),
      );
      setSidebarOpen(false);
    } catch (cause) {
      setRequestError(cause instanceof Error ? cause.message : 'Could not load saved SOAP request.');
    }
  }

  async function saveSoapRequest() {
    if (!canSave) return;
    setSaveBusy(true);
    setStatusMsg('');
    setRequestError('');
    const name = loadedSavedId && loadedSavedName ? loadedSavedName : deriveSoapName(url);
    const payload = {
      name,
      method,
      url: url.trim(),
      wsdlUrl: wsdlUrl.trim() || null,
      headers: headers.map(({ key, value, enabled }) => ({ key, value, enabled })),
      auth,
      body: method === 'POST' ? body : '',
      allowPrivateNetwork,
    };
    try {
      const res = loadedSavedId
        ? await fetch(`/api/soap/saved/${encodeURIComponent(loadedSavedId)}`, {
            method: 'PATCH',
            headers: UI_HEADERS,
            body: JSON.stringify(payload),
          })
        : await fetch('/api/soap/saved', {
            method: 'POST',
            headers: UI_HEADERS,
            body: JSON.stringify(payload),
          });
      const data = (await res.json().catch(() => ({}))) as { id?: string; name?: string; error?: string };
      if (!res.ok) throw new Error(data.error ?? 'Could not save SOAP request.');
      if (!loadedSavedId && data.id) {
        setLoadedSavedId(data.id);
        setLoadedSavedName(data.name ?? name);
      }
      setLoadedSnapshot(currentFingerprint);
      setStatusMsg(loadedSavedId ? 'SOAP request updated.' : 'SOAP request saved.');
      setRailTab('Saved');
      await loadSidebarData();
    } catch (cause) {
      setRequestError(cause instanceof Error ? cause.message : 'Could not save SOAP request.');
    } finally {
      setSaveBusy(false);
    }
  }

  async function deleteHistoryItem(id: string) {
    const res = await fetch(`/api/soap/history/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'X-Apiman-Client': 'local-ui' },
    });
    if (res.ok) {
      if (selectedHistoryId === id) setSelectedHistoryId(null);
      await loadSidebarData();
    }
  }

  async function clearAllHistory() {
    const res = await fetch('/api/soap/history', {
      method: 'DELETE',
      headers: { 'X-Apiman-Client': 'local-ui' },
    });
    setConfirmClearHistory(false);
    if (res.ok) {
      setSelectedHistoryId(null);
      await loadSidebarData();
    }
  }

  async function confirmDeleteSaved() {
    if (!pendingDeleteSaved) return;
    const id = pendingDeleteSaved.id;
    const res = await fetch(`/api/soap/saved/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'X-Apiman-Client': 'local-ui' },
    });
    setPendingDeleteSaved(null);
    if (res.ok) {
      if (loadedSavedId === id) {
        setLoadedSavedId(null);
        setLoadedSavedName('');
        setLoadedSnapshot('');
      }
      await loadSidebarData();
    }
  }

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
    setResponseTruncated(false);
    try {
      const res = await fetch('/api/soap/execute', {
        method: 'POST',
        headers: UI_HEADERS,
        body: JSON.stringify({
          method,
          url: url.trim(),
          wsdlUrl: wsdlUrl.trim() || null,
          headers: headers.map(({ key, value, enabled }) => ({ key, value, enabled })),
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
      setResponseTruncated(payload.responseBodyTruncated === true);
      if (typeof payload.historyId === 'string') setSelectedHistoryId(payload.historyId);
      await loadSidebarData();
    } catch (cause) {
      setRequestError(cause instanceof Error ? cause.message : 'SOAP/XML request failed.');
    } finally {
      setBusy(false);
    }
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

  async function duplicateSaved(id: string) {
    const res = await fetch(`/api/soap/saved/${encodeURIComponent(id)}/duplicate`, {
      method: 'POST',
      headers: { 'X-Apiman-Client': 'local-ui' },
    });
    if (res.ok) await loadSidebarData();
  }

  async function moveSaved(id: string, collectionId: string | null) {
    const res = await fetch(`/api/soap/saved/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: UI_HEADERS,
      body: JSON.stringify({ collectionId }),
    });
    if (res.ok) await loadSidebarData();
  }

  async function reorderCollections(orderedIds: string[]) {
    const res = await fetch('/api/soap/collections/reorder', {
      method: 'PUT',
      headers: UI_HEADERS,
      body: JSON.stringify({ orderedIds }),
    });
    if (res.ok) await loadSidebarData();
  }

  async function reorderRequests(collectionId: string | null, orderedIds: string[]) {
    const res = await fetch('/api/soap/saved/reorder', {
      method: 'PUT',
      headers: UI_HEADERS,
      body: JSON.stringify({ collectionId, orderedIds }),
    });
    if (res.ok) await loadSidebarData();
  }

  function addCollection() {
    setCollectionPrompt({
      title: 'New SOAP collection',
      submitLabel: 'Create',
      onSubmit: async (name) => {
        const res = await fetch('/api/soap/collections', {
          method: 'POST',
          headers: UI_HEADERS,
          body: JSON.stringify({ name }),
        });
        if (res.ok) await loadSidebarData();
      },
    });
  }

  function renameCollection(id: string) {
    const current = collections.find((c) => c.id === id);
    if (!current) return;
    setCollectionPrompt({
      title: 'Rename SOAP collection',
      initialValue: current.name,
      submitLabel: 'Rename',
      onSubmit: async (name) => {
        const res = await fetch(`/api/soap/collections/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: UI_HEADERS,
          body: JSON.stringify({ name }),
        });
        if (res.ok) await loadSidebarData();
      },
    });
  }

  async function confirmDeleteCollection() {
    if (!pendingDeleteCollection) return;
    const id = pendingDeleteCollection.id;
    const res = await fetch(`/api/soap/collections/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'X-Apiman-Client': 'local-ui' },
    });
    setPendingDeleteCollection(null);
    if (res.ok) await loadSidebarData();
  }

  const sidebarProps = {
    activeTab: railTab,
    onTabChange: setRailTab,
    history: historyItems,
    saved: savedItems,
    collections,
    selectedHistoryId,
    selectedSavedId: loadedSavedId,
    loading: railLoading,
    onSelectHistory: (id: string) => void restoreHistory(id),
    onDeleteHistory: (id: string) => void deleteHistoryItem(id),
    onClearHistory: () => setConfirmClearHistory(true),
    onExportHistory: () => setExportHistoryOpen(true),
    onSelectSaved: (id: string) => void restoreSaved(id),
    onDuplicateSaved: (id: string) => void duplicateSaved(id),
    onDeleteSaved: (id: string) => {
      const target = savedItems.find((s) => s.id === id);
      if (target) setPendingDeleteSaved(target);
    },
    onMoveSaved: (id: string, collectionId: string | null) => void moveSaved(id, collectionId),
    onReorderCollections: (orderedIds: string[]) => void reorderCollections(orderedIds),
    onReorderRequests: (collectionId: string | null, orderedIds: string[]) => void reorderRequests(collectionId, orderedIds),
    onRenameCollection: renameCollection,
    onDeleteCollection: (id: string) => {
      const target = collections.find((c) => c.id === id);
      if (target) setPendingDeleteCollection(target);
    },
    onAddCollection: addCollection,
  };

  const sidebarContent = <SoapSidebar {...sidebarProps} />;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
      {/* Desktop sidebar (resizable, locked open >= 1024px) */}
      <aside
        aria-label="SOAP History and Saved"
        style={{ width: `${sidebarWidth}px` }}
        className="sidebar hidden shrink-0 flex-col lg:flex"
      >
        {sidebarContent}
      </aside>
      <div className="hidden lg:flex">
        <RailResizeHandle width={sidebarWidth} onChange={setSidebarWidth} label="Resize SOAP sidebar" />
      </div>

      {/* Mobile drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <button type="button" aria-label="Close SOAP sidebar" tabIndex={-1} className="absolute inset-0 bg-black/60" onClick={() => setSidebarOpen(false)} />
          <aside role="dialog" aria-modal="true" aria-label="SOAP History and Saved" className="sidebar drawer relative flex h-full w-[min(290px,86vw)] flex-col">
            <SoapSidebar {...sidebarProps} onClose={() => setSidebarOpen(false)} />
          </aside>
        </div>
      )}

      <main className="workspace flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pt-3 sm:px-4 sm:pt-4">
        {/* WSDL checker bar */}
        <section aria-label="WSDL importer" className="panel flex shrink-0 flex-wrap items-center gap-2 px-3 py-2 text-xs">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open SOAP history and saved sidebar"
            className="secondary-button !min-h-[34px] !px-2 lg:hidden"
          >
            <PanelLeft size={14} aria-hidden="true" />
          </button>
          <Code2 size={15} className="shrink-0 text-sky-300" aria-hidden="true" />
          <input
            type="url"
            value={wsdlUrl}
            onChange={(e) => setWsdlUrl(e.target.value)}
            placeholder="https://example.com/service?wsdl"
            aria-label="WSDL URL"
            className="form-input !h-9 min-w-[160px] flex-1 font-mono text-xs"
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
              className="form-input !h-10 w-[96px] shrink-0 text-xs font-bold"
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
              className="form-input !h-10 min-w-[160px] flex-1 font-mono text-xs"
            />
            <button
              type="button"
              onClick={startNewRequest}
              title="New SOAP request"
              aria-label="New SOAP request"
              className="secondary-button !min-h-[40px] !px-2.5 text-xs"
            >
              <FilePlus2 size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={!canSave}
              onClick={() => void saveSoapRequest()}
              title={loadedSavedId ? (hasUnsavedChanges ? 'Update saved SOAP request' : 'No unsaved changes') : 'Save SOAP request'}
              className="secondary-button !min-h-[40px] text-xs disabled:!cursor-not-allowed disabled:opacity-45"
            >
              <Save size={14} aria-hidden="true" />{' '}
              <span className="hidden sm:inline">{loadedSavedId ? 'Update' : 'Save'}</span>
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

        <div className="grid min-h-[340px] flex-1 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,44fr)_minmax(0,56fr)]">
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
                <AuthEditor auth={auth} decryptError={authDecryptError} onChange={(next) => { setAuth(next); setAuthDecryptError(false); }} />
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
                    <button
                      type="button"
                      className={`ghost-button !min-h-[24px] !px-2 text-xs ${wrapReq ? 'bg-white/10 text-white' : ''}`}
                      aria-pressed={wrapReq}
                      aria-label="Wrap XML request body"
                      onClick={() => setWrapReq((w) => !w)}
                    >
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
                  theme={theme}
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
                <div className="flex flex-wrap items-center gap-1">
                  <button type="button" className="ghost-button !min-h-[26px] !px-2 text-xs" onClick={() => openEditorSearch(resEditorRef, false)} aria-label="Find in XML response" title="Find">
                    <Search size={13} aria-hidden="true" />
                  </button>
                  <button type="button" className={`ghost-button !min-h-[26px] !px-2 text-xs ${wrapRes ? 'bg-white/10 text-white' : ''}`} aria-pressed={wrapRes} onClick={() => setWrapRes((w) => !w)} aria-label="Wrap XML response" title="Wrap">
                    <WrapText size={13} aria-hidden="true" />
                  </button>
                  <button type="button" className="ghost-button !min-h-[26px] !px-2 text-xs" onClick={() => setShowRawRes((r) => !r)}>
                    {showRawRes ? 'Pretty' : 'Raw'}
                  </button>
                  <button
                    type="button"
                    className="ghost-button !min-h-[26px] !px-2 text-xs disabled:!cursor-not-allowed disabled:opacity-45"
                    disabled={!hasCompare}
                    onClick={() => onCompare(displayedResBody)}
                    aria-label="Compare XML response"
                    title={hasCompare ? 'Open in Compare' : 'Compare feature is disabled for your account'}
                  >
                    <GitCompareArrows size={13} aria-hidden="true" />
                  </button>
                  {loadedSavedId && (
                    <button
                      type="button"
                      className="ghost-button !min-h-[26px] !px-2 text-xs"
                      onClick={() => setSnapshotsOpen(true)}
                      aria-label="SOAP snapshots"
                      title="Snapshots"
                    >
                      <Camera size={13} aria-hidden="true" />
                    </button>
                  )}
                  <button type="button" className="ghost-button !min-h-[26px] !px-2 text-xs" onClick={downloadXml} aria-label="Download XML response" title="Download XML">
                    <Download size={13} aria-hidden="true" />
                  </button>
                  <button type="button" className="ghost-button !min-h-[26px] !px-2 text-xs" onClick={() => void copyResponse()} aria-label="Copy XML response" title="Copy">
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
                  {responseTruncated && <span className="text-amber-200">Truncated</span>}
                </div>
                <CodeMirror
                  ref={resEditorRef}
                  value={displayedResBody}
                  extensions={resExtensions}
                  theme={theme}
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

        {snapshotsOpen && loadedSavedId && (
          <SoapSnapshotsModal
            requestId={loadedSavedId}
            requestName={loadedSavedName || 'SOAP Request'}
            currentResponse={response}
            hasCompare={hasCompare}
            onDiffSnapshot={(baselineBody, currentBody) => {
              setSnapshotsOpen(false);
              onDiffSnapshot(formatXml(baselineBody), formatXml(currentBody));
            }}
            onClose={() => setSnapshotsOpen(false)}
          />
        )}

        <ConfirmModal
          open={confirmClearHistory}
          title="Clear SOAP history?"
          description="All entries in your SOAP/XML history will be permanently deleted. REST Workbench history is unaffected."
          confirmLabel="Clear history"
          tone="danger"
          onCancel={() => setConfirmClearHistory(false)}
          onConfirm={() => void clearAllHistory()}
        />

        {exportHistoryOpen && (
          <ExportHistoryModal
            count={historyItems.length}
            endpoint="/api/soap/history/export"
            title="Export SOAP history"
            defaultFilenamePrefix="apiman-soap-history"
            primaryFormat="xml"
            onClose={() => setExportHistoryOpen(false)}
          />
        )}

        <ConfirmModal
          open={pendingDeleteCollection !== null}
          title="Delete SOAP collection?"
          description={pendingDeleteCollection ? `Delete "${pendingDeleteCollection.name}"? Its saved SOAP requests will move to Uncategorized.` : ''}
          confirmLabel="Delete collection"
          tone="danger"
          onCancel={() => setPendingDeleteCollection(null)}
          onConfirm={() => void confirmDeleteCollection()}
        />

        <PromptModal
          open={collectionPrompt !== null}
          title={collectionPrompt?.title ?? ''}
          label="Collection name"
          placeholder="e.g. Billing SOAP"
          initialValue={collectionPrompt?.initialValue}
          maxLength={120}
          submitLabel={collectionPrompt?.submitLabel ?? 'Save'}
          busy={promptBusy}
          onCancel={() => { if (!promptBusy) setCollectionPrompt(null); }}
          onSubmit={(value) => {
            if (!collectionPrompt || promptBusy) return;
            setPromptBusy(true);
            void collectionPrompt.onSubmit(value).finally(() => {
              setPromptBusy(false);
              setCollectionPrompt(null);
            });
          }}
        />

        <ConfirmModal
          open={pendingDeleteSaved !== null}
          title="Delete saved SOAP request?"
          description={pendingDeleteSaved ? `Delete "${pendingDeleteSaved.name}" and its snapshots?` : ''}
          confirmLabel="Delete request"
          tone="danger"
          onCancel={() => setPendingDeleteSaved(null)}
          onConfirm={() => void confirmDeleteSaved()}
        />
      </main>
    </div>
  );
}
