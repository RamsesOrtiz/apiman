import { useCallback, useEffect, useMemo, useState } from 'react';
import type { HttpMethod, MockEndpoint } from '../types';
import { toCurl, type ParsedCurlRequest } from '../utils/curl';
import { ImportCurlModal } from './ImportCurlModal';
import { ConfirmModal } from './Modal';
import { MockEditorPane } from './mocks/MockEditorPane';
import { MockListPane } from './mocks/MockListPane';
import {
  FORBIDDEN_HEADERS,
  SLUG_PATTERN,
  defaultDraft,
  draftFromMock,
  isDraftEqual,
  validateDraft,
  type MockDraft,
} from './mocks/mockValidation';

const UI_HEADERS = { 'X-Apiman-Client': 'local-ui' } as const;

export function MocksView({
  active,
  hasWorkbench,
  onTestInWorkbench,
}: {
  active: boolean;
  hasWorkbench: boolean;
  onTestInWorkbench: (method: HttpMethod, url: string) => void;
}) {
  const [mocks, setMocks] = useState<MockEndpoint[]>([]);
  const [limit, setLimit] = useState(5);
  const [username, setUsername] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [rateLimitMax, setRateLimitMax] = useState(60);
  const [rateLimitWindowMs, setRateLimitWindowMs] = useState(60_000);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<MockDraft>(defaultDraft);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [curlCopied, setCurlCopied] = useState(false);
  const [importCurlOpen, setImportCurlOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<MockEndpoint | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const loadMocks = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/mocks', { cache: 'no-store', headers: UI_HEADERS });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        items?: MockEndpoint[];
        limit?: number;
        username?: string;
        baseUrl?: string;
        rateLimitMax?: number;
        rateLimitWindowMs?: number;
      };
      if (!res.ok) throw new Error(data.error ?? 'Could not load mocks.');
      setMocks(data.items ?? []);
      setLimit(data.limit ?? 5);
      setUsername(data.username ?? '');
      setBaseUrl(data.baseUrl ?? '');
      setRateLimitMax(data.rateLimitMax ?? 60);
      setRateLimitWindowMs(data.rateLimitWindowMs ?? 60_000);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load mocks.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (active) void loadMocks();
  }, [active, loadMocks]);

  const fieldErrors = useMemo(() => validateDraft(draft), [draft]);
  const hasValidationErrors = Object.keys(fieldErrors).length > 0;
  const atLimit = selectedId === null && mocks.length >= limit;
  const selectedMock = useMemo(
    () => (selectedId ? mocks.find((m) => m.id === selectedId) ?? null : null),
    [mocks, selectedId],
  );
  const isDirty = useMemo(
    () => (selectedMock ? !isDraftEqual(draft, draftFromMock(selectedMock)) : true),
    [draft, selectedMock],
  );
  const previewPath = `/api/mock/${username || 'user'}/${draft.method.toLowerCase()}/${draft.name.trim() || 'mock_name'}`;
  const previewUrl = baseUrl ? `${baseUrl}${previewPath}` : previewPath;
  const canSave = !saving && !hasValidationErrors && !atLimit && isDirty;

  function startNewMock() {
    setSelectedId(null);
    setDraft(defaultDraft());
    setError('');
    setStatusMsg('');
  }

  function selectMock(mock: MockEndpoint) {
    setSelectedId(mock.id);
    setDraft(draftFromMock(mock));
    setError('');
    setStatusMsg('');
  }

  async function saveMock() {
    if (!canSave) return;
    setSaving(true);
    setError('');
    setStatusMsg('');
    const payload = {
      name: draft.name.trim(),
      method: draft.method,
      statusCode: Number(draft.statusCode),
      delayMs: Number(draft.delayMs),
      isActive: draft.isActive,
      headers: draft.headers.map(({ key, value, enabled }) => ({ key, value, enabled })),
      body: draft.body,
    };
    try {
      const res = selectedId
        ? await fetch(`/api/mocks/${encodeURIComponent(selectedId)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...UI_HEADERS },
            body: JSON.stringify(payload),
          })
        : await fetch('/api/mocks', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...UI_HEADERS },
            body: JSON.stringify(payload),
          });
      const result = (await res.json().catch(() => ({}))) as MockEndpoint & { error?: string };
      if (!res.ok) throw new Error(result.error ?? `Could not save mock (HTTP ${res.status}).`);
      setSelectedId(result.id);
      setDraft(draftFromMock(result));
      setStatusMsg(selectedId ? 'Mock updated.' : 'Mock created.');
      await loadMocks();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save mock.');
    } finally {
      setSaving(false);
    }
  }

  async function toggleMockActive(mock: MockEndpoint) {
    setError('');
    setStatusMsg('');
    try {
      const res = await fetch(`/api/mocks/${encodeURIComponent(mock.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...UI_HEADERS },
        body: JSON.stringify({ isActive: !mock.isActive }),
      });
      const result = (await res.json().catch(() => ({}))) as MockEndpoint & { error?: string };
      if (!res.ok) throw new Error(result.error ?? 'Could not toggle mock.');
      if (selectedId === mock.id) setDraft((d) => ({ ...d, isActive: result.isActive }));
      await loadMocks();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not toggle mock.');
    }
  }

  async function confirmDelete() {
    if (!pendingDelete || deleteBusy) return;
    setDeleteBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/mocks/${encodeURIComponent(pendingDelete.id)}`, {
        method: 'DELETE',
        headers: UI_HEADERS,
      });
      if (!res.ok) throw new Error('Could not delete mock.');
      if (selectedId === pendingDelete.id) startNewMock();
      setPendingDelete(null);
      await loadMocks();
    } catch (cause) {
      setPendingDelete(null);
      setError(cause instanceof Error ? cause.message : 'Could not delete mock.');
    } finally {
      setDeleteBusy(false);
    }
  }

  function handleImportCurl(parsed: ParsedCurlRequest) {
    let derivedName = draft.name;
    try {
      const u = new URL(parsed.url);
      const lastSegment = u.pathname.split('/').filter(Boolean).pop();
      if (lastSegment && SLUG_PATTERN.test(lastSegment)) derivedName = lastSegment.slice(0, 64);
    } catch { /* keep current name */ }
    setDraft((d) => ({
      ...d,
      name: derivedName,
      method: parsed.method,
      headers: parsed.headers.length
        ? parsed.headers.filter((h) => !FORBIDDEN_HEADERS.has(h.key.trim().toLowerCase()))
        : d.headers,
      body: parsed.body || d.body,
    }));
    setStatusMsg('Imported cURL template into draft.');
  }

  async function copyCurl() {
    const command = toCurl({
      method: draft.method,
      url: previewUrl,
      headers: [],
      auth: { type: 'none' },
      body: '',
    });
    try {
      await navigator.clipboard.writeText(command);
      setCurlCopied(true);
      window.setTimeout(() => setCurlCopied(false), 1400);
    } catch {
      setError('Could not copy cURL command to clipboard.');
    }
  }

  return (
    <main className="workspace flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pt-3 sm:px-4 sm:pt-4">
      <div className="grid min-h-[420px] flex-1 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,36fr)_minmax(0,64fr)]">
        <MockListPane
          mocks={mocks}
          limit={limit}
          rateLimitMax={rateLimitMax}
          rateLimitWindowMs={rateLimitWindowMs}
          loading={loading}
          selectedId={selectedId}
          onNew={startNewMock}
          onSelect={selectMock}
          onToggleActive={(mock) => void toggleMockActive(mock)}
          onDelete={setPendingDelete}
        />
        <MockEditorPane
          selectedId={selectedId}
          draft={draft}
          fieldErrors={fieldErrors}
          previewUrl={previewUrl}
          limit={limit}
          atLimit={atLimit}
          saving={saving}
          canSave={canSave}
          error={error}
          statusMsg={statusMsg}
          curlCopied={curlCopied}
          onChangeDraft={setDraft}
          onOpenImportCurl={() => setImportCurlOpen(true)}
          onCopyCurl={() => void copyCurl()}
          hasWorkbench={hasWorkbench}
          onTestInWorkbench={() => { if (hasWorkbench) onTestInWorkbench(draft.method, previewUrl); }}
          onSave={() => void saveMock()}
        />
      </div>

      {importCurlOpen && <ImportCurlModal onImport={handleImportCurl} onClose={() => setImportCurlOpen(false)} />}
      <ConfirmModal
        open={pendingDelete !== null}
        title="Delete mock?"
        description={pendingDelete ? `Delete ${pendingDelete.method} mock "${pendingDelete.name}"?` : ''}
        confirmLabel="Delete mock"
        tone="danger"
        busy={deleteBusy}
        onCancel={() => { if (!deleteBusy) setPendingDelete(null); }}
        onConfirm={() => void confirmDelete()}
      />
    </main>
  );
}
