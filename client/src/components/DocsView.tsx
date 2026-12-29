import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  CheckSquare,
  Code,
  Copy,
  Download,
  ExternalLink,
  Heading2,
  Italic,
  Link2,
  List,
  ListOrdered,
  PanelLeft,
  Pin,
  Printer,
  Quote,
  Save,
  Strikethrough,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmModal } from './Modal';
import { DocsSidebar } from './docs/DocsSidebar';
import { SafeMarkdown } from './docs/SafeMarkdown';
import {
  buildMarkdownExport,
  buildPlainTextExport,
  countWords,
  safeFilename,
  stripMarkdownToText,
} from './docs/docExport';
import {
  FONT_SIZE_OPTIONS,
  TEXT_ALIGN_OPTIONS,
  TEXT_COLOR_OPTIONS,
  fontSizeClass,
  fontSizePrintPx,
  textAlignClass,
  textColorClass,
  textColorPrintHex,
  type DocDetail,
  type DocFontSize,
  type DocLinkItem,
  type DocSummary,
  type DocTextAlign,
  type DocTextColor,
} from './docs/docStyles';

const UI_HEADERS = { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' } as const;
const MAX_BODY_CHARS = 50_000;
const MAX_TAGS = 10;

type ViewMode = 'write' | 'split' | 'preview';

function buildFingerprint(values: {
  title: string;
  body: string;
  tags: string[];
  fontSize: DocFontSize;
  textAlign: DocTextAlign;
  textColor: DocTextColor;
  isPinned: boolean;
  links: DocLinkItem[];
}): string {
  return JSON.stringify({
    title: values.title.trim(),
    body: values.body,
    tags: values.tags,
    fontSize: values.fontSize,
    textAlign: values.textAlign,
    textColor: values.textColor,
    isPinned: values.isPinned,
    links: values.links.map((l) => `${l.kind}:${l.requestId}`),
  });
}

function downloadBlob(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function DocsView({
  hasWorkbench,
  hasSoap,
  onOpenRestRequest,
  onOpenSoapRequest,
}: {
  hasWorkbench: boolean;
  hasSoap: boolean;
  onOpenRestRequest: (requestId: string) => void;
  onOpenSoapRequest: (requestId: string) => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pendingSelectionRef = useRef<{ start: number; end: number } | null>(null);

  const [docs, setDocs] = useState<DocSummary[]>([]);
  const [maxDocs, setMaxDocs] = useState(100);
  const [linkableRequests, setLinkableRequests] = useState<DocLinkItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<'updated' | 'title'>('updated');
  const [activeTag, setActiveTag] = useState('');

  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [loadedFingerprint, setLoadedFingerprint] = useState('');

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState('');
  const [fontSize, setFontSize] = useState<DocFontSize>('base');
  const [textAlign, setTextAlign] = useState<DocTextAlign>('left');
  const [textColor, setTextColor] = useState<DocTextColor>('default');
  const [isPinned, setIsPinned] = useState(false);
  const [links, setLinks] = useState<DocLinkItem[]>([]);
  const [selectedLinkKey, setSelectedLinkKey] = useState('');

  const [viewMode, setViewMode] = useState<ViewMode>('write');
  const [exportOpen, setExportOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [pendingDelete, setPendingDelete] = useState<DocSummary | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const d of docs) {
      for (const t of d.tags) set.add(t);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [docs]);

  const currentFingerprint = useMemo(
    () => buildFingerprint({ title, body, tags, fontSize, textAlign, textColor, isPinned, links }),
    [title, body, tags, fontSize, textAlign, textColor, isPinned, links],
  );
  const isDirty = loadedId !== null ? loadedFingerprint !== currentFingerprint : Boolean(title.trim() || body.trim());
  const canSave = !saving && Boolean(title.trim()) && (loadedId === null || isDirty);
  const wordCount = useMemo(() => countWords(body), [body]);

  useLayoutEffect(() => {
    const sel = pendingSelectionRef.current;
    const el = textareaRef.current;
    if (sel && el) {
      pendingSelectionRef.current = null;
      el.focus();
      el.setSelectionRange(sel.start, sel.end);
    }
  }, [body]);

  const loadDocs = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (activeTag) params.set('tag', activeTag);
      params.set('sort', sortMode);
      const res = await fetch(`/api/docs?${params.toString()}`, {
        cache: 'no-store',
        headers: { 'X-Apiman-Client': 'local-ui' },
      });
      const data = (await res.json().catch(() => ({}))) as {
        items?: DocSummary[];
        maxDocs?: number;
        linkableRequests?: DocLinkItem[];
      };
      if (res.ok) {
        setDocs(data.items ?? []);
        setMaxDocs(data.maxDocs ?? 100);
        setLinkableRequests(data.linkableRequests ?? []);
      }
    } catch {
      /* ignore transient fetch errors */
    } finally {
      setLoading(false);
    }
  }, [searchQuery, activeTag, sortMode]);

  useEffect(() => {
    void loadDocs();
  }, [loadDocs]);

  const saveDoc = useCallback(async () => {
    if (!canSave) return;
    setSaving(true);
    setError('');
    setStatusMsg('');
    const payload = {
      title: title.trim(),
      body,
      tags,
      fontSize,
      textAlign,
      textColor,
      isPinned,
      links: links.map((l) => ({ kind: l.kind, requestId: l.requestId })),
    };
    try {
      const res = loadedId
        ? await fetch(`/api/docs/${encodeURIComponent(loadedId)}`, {
            method: 'PATCH',
            headers: UI_HEADERS,
            body: JSON.stringify(payload),
          })
        : await fetch('/api/docs', {
            method: 'POST',
            headers: UI_HEADERS,
            body: JSON.stringify(payload),
          });
      const data = (await res.json().catch(() => ({}))) as DocDetail & { error?: string };
      if (!res.ok) throw new Error(data.error ?? 'Could not save document.');
      setLoadedId(data.id);
      setTitle(data.title);
      setBody(data.body);
      setTags(data.tags);
      setFontSize(data.fontSize);
      setTextAlign(data.textAlign);
      setTextColor(data.textColor);
      setIsPinned(data.isPinned);
      setLinks(data.links);
      setLoadedFingerprint(
        buildFingerprint({
          title: data.title,
          body: data.body,
          tags: data.tags,
          fontSize: data.fontSize,
          textAlign: data.textAlign,
          textColor: data.textColor,
          isPinned: data.isPinned,
          links: data.links,
        }),
      );
      setStatusMsg(loadedId ? 'Document updated.' : 'Document created.');
      await loadDocs();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save document.');
    } finally {
      setSaving(false);
    }
  }, [canSave, loadedId, title, body, tags, fontSize, textAlign, textColor, isPinned, links, loadDocs]);

  // Ctrl+S / Cmd+S shortcut inside Docs editor
  const saveRef = useRef(saveDoc);
  saveRef.current = saveDoc;
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS' && !e.altKey && !e.shiftKey) {
        const el = document.getElementById('apiman-docs-root');
        if (el && !el.closest('.hidden')) {
          e.preventDefault();
          e.stopPropagation();
          void saveRef.current();
        }
      }
    }
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  function startNewDoc() {
    setLoadedId(null);
    setLoadedFingerprint('');
    setTitle('');
    setBody('');
    setTags([]);
    setTagDraft('');
    setFontSize('base');
    setTextAlign('left');
    setTextColor('default');
    setIsPinned(false);
    setLinks([]);
    setError('');
    setStatusMsg('');
    setSidebarOpen(false);
  }

  async function selectDoc(id: string, preserveStatus = false) {
    setError('');
    if (!preserveStatus) setStatusMsg('');
    try {
      const res = await fetch(`/api/docs/${encodeURIComponent(id)}`, {
        cache: 'no-store',
        headers: { 'X-Apiman-Client': 'local-ui' },
      });
      const data = (await res.json().catch(() => ({}))) as DocDetail & { error?: string };
      if (!res.ok) throw new Error(data.error ?? 'Could not load document.');
      setLoadedId(data.id);
      setTitle(data.title);
      setBody(data.body);
      setTags(data.tags);
      setFontSize(data.fontSize);
      setTextAlign(data.textAlign);
      setTextColor(data.textColor);
      setIsPinned(data.isPinned);
      setLinks(data.links);
      setLoadedFingerprint(
        buildFingerprint({
          title: data.title,
          body: data.body,
          tags: data.tags,
          fontSize: data.fontSize,
          textAlign: data.textAlign,
          textColor: data.textColor,
          isPinned: data.isPinned,
          links: data.links,
        }),
      );
      setSidebarOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load document.');
    }
  }

  async function duplicateDoc(id: string) {
    setError('');
    setStatusMsg('');
    try {
      const res = await fetch(`/api/docs/${encodeURIComponent(id)}/duplicate`, {
        method: 'POST',
        headers: { 'X-Apiman-Client': 'local-ui' },
      });
      const data = (await res.json().catch(() => ({}))) as DocDetail & { error?: string };
      if (!res.ok) throw new Error(data.error ?? 'Could not duplicate document.');
      await loadDocs();
      await selectDoc(data.id, true);
      setStatusMsg('Document duplicated.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not duplicate document.');
    }
  }

  async function confirmDelete() {
    if (!pendingDelete || deleteBusy) return;
    setDeleteBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/docs/${encodeURIComponent(pendingDelete.id)}`, {
        method: 'DELETE',
        headers: { 'X-Apiman-Client': 'local-ui' },
      });
      if (!res.ok) throw new Error('Could not delete document.');
      if (loadedId === pendingDelete.id) startNewDoc();
      setPendingDelete(null);
      setStatusMsg('Document deleted.');
      await loadDocs();
    } catch (cause) {
      setPendingDelete(null);
      setError(cause instanceof Error ? cause.message : 'Could not delete document.');
    } finally {
      setDeleteBusy(false);
    }
  }

  function applyFormat(prefix: string, suffix: string, fallback: string) {
    const el = textareaRef.current;
    if (!el) {
      setBody((curr) => `${curr}${prefix}${fallback}${suffix}`);
      return;
    }
    let start = el.selectionStart;
    let end = el.selectionEnd;
    let selected = body.slice(start, end);

    // If selection happens to include :::align or :::size-* fences, move range inside the fences.
    const fenceMatch = /^:::(?:left|center|right|justify|size-sm|size-base|size-lg|size-xl)\r?\n([\s\S]*?)\r?\n:::$/i.exec(selected);
    if (fenceMatch) {
      const openLen = selected.indexOf('\n') + 1;
      const closeLen = selected.length - selected.lastIndexOf('\n');
      start += openLen;
      end -= closeLen;
      selected = fenceMatch[1]!;
    }

    const inner = selected || fallback;
    const next = `${body.slice(0, start)}${prefix}${inner}${suffix}${body.slice(end)}`;
    pendingSelectionRef.current = { start: start + prefix.length, end: start + prefix.length + inner.length };
    setBody(next);
  }

  function applyBlockDirective(
    token: string,
    sameKindRe: RegExp,
    onEmptyFallback: () => void,
  ) {
    const el = textareaRef.current;
    if (!el) {
      onEmptyFallback();
      return;
    }
    let start = el.selectionStart;
    let end = el.selectionEnd;

    // Expand selection to full line boundaries so block directives always act on whole lines/blocks.
    if (start === end && !body.trim()) {
      onEmptyFallback();
      return;
    }
    start = body.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
    const nextNl = body.indexOf('\n', end);
    end = nextNl === -1 ? body.length : nextNl;

    const openFence = `:::${token}\n`;
    const before = body.slice(0, start);
    const after = body.slice(end);
    const openMatch = /(^|\n)(:::([^\n]+)\n)$/i.exec(before);
    const closeMatch = /^(\n:::)(?=\n|$)/.exec(after);
    if (openMatch && closeMatch && sameKindRe.test(openMatch[3]!.trim())) {
      const openStart = before.length - openMatch[2]!.length;
      const closeEnd = end + closeMatch[1]!.length;
      const inner = body.slice(start, end);
      const replacement = `${openFence}${inner}\n:::`;
      const next = `${body.slice(0, openStart)}${replacement}${body.slice(closeEnd)}`;
      pendingSelectionRef.current = {
        start: openStart + openFence.length,
        end: openStart + openFence.length + inner.length,
      };
      setBody(next);
      return;
    }

    const selected = body.slice(start, end);
    const wrappedMatch = /^:::([^\n]+)\r?\n([\s\S]*?)\r?\n:::$/i.exec(selected.trim());
    const inner = wrappedMatch && sameKindRe.test(wrappedMatch[1]!.trim()) ? wrappedMatch[2]! : selected;
    const replacement = `${openFence}${inner}\n:::`;
    const next = `${body.slice(0, start)}${replacement}${body.slice(end)}`;
    pendingSelectionRef.current = {
      start: start + openFence.length,
      end: start + openFence.length + inner.length,
    };
    setBody(next);
  }

  function applyBlockAlign(align: DocTextAlign) {
    applyBlockDirective(align, /^(?:left|center|right|justify)$/i, () => setTextAlign(align));
  }

  function applyBlockSize(size: DocFontSize) {
    applyBlockDirective(`size-${size}`, /^size-(?:sm|base|lg|xl)$/i, () => setFontSize(size));
  }

  function addTag() {
    const clean = tagDraft.trim().slice(0, 32);
    if (!clean || tags.length >= MAX_TAGS) return;
    if (tags.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      setTagDraft('');
      return;
    }
    setTags((curr) => [...curr, clean]);
    setTagDraft('');
  }

  function addSelectedLink() {
    if (!selectedLinkKey) return;
    const match = linkableRequests.find((r) => `${r.kind}:${r.requestId}` === selectedLinkKey);
    if (!match) return;
    if (links.some((l) => l.kind === match.kind && l.requestId === match.requestId)) return;
    setLinks((curr) => [...curr, match]);
    setSelectedLinkKey('');
  }

  async function copyPlainText() {
    setExportOpen(false);
    try {
      await navigator.clipboard.writeText(stripMarkdownToText(body));
      setCopied(true);
      setStatusMsg('Plain text copied to clipboard.');
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      setError('Could not copy text.');
    }
  }

  function handleDownloadTxt() {
    setExportOpen(false);
    const txt = buildPlainTextExport({ title, tags, body, links });
    downloadBlob(txt, safeFilename(title, 'txt'), 'text/plain;charset=utf-8');
  }

  function handleDownloadMd() {
    setExportOpen(false);
    const md = buildMarkdownExport({ title, tags, body, links });
    downloadBlob(md, safeFilename(title, 'md'), 'text/markdown;charset=utf-8');
  }

  function handleExportPdf() {
    setExportOpen(false);
    window.print();
  }

  const styledTextClasses = `${fontSizeClass(fontSize)} ${textAlignClass(textAlign)} ${textColorClass(textColor)}`;
  const activeSummary = loadedId ? docs.find((d) => d.id === loadedId) ?? null : null;

  return (
    <div id="apiman-docs-root" className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
      {/* Desktop sidebar */}
      <aside aria-label="Saved documents rail" className="sidebar hidden w-[260px] shrink-0 flex-col border-r border-white/[0.08] lg:flex print:hidden">
        <DocsSidebar
          docs={docs}
          maxDocs={maxDocs}
          selectedId={loadedId}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          sortMode={sortMode}
          onSortChange={setSortMode}
          allTags={allTags}
          activeTag={activeTag}
          onTagChange={setActiveTag}
          loading={loading}
          onNewDoc={startNewDoc}
          onSelectDoc={(id) => void selectDoc(id)}
          onDuplicateDoc={(id) => void duplicateDoc(id)}
          onDeleteDoc={(doc) => setPendingDelete(doc)}
        />
      </aside>

      {/* Mobile drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden print:hidden">
          <button type="button" aria-label="Close docs sidebar" tabIndex={-1} className="absolute inset-0 bg-black/60" onClick={() => setSidebarOpen(false)} />
          <aside role="dialog" aria-modal="true" aria-label="Saved documents rail" className="sidebar drawer relative flex h-full w-[min(290px,86vw)] flex-col">
            <DocsSidebar
              docs={docs}
              maxDocs={maxDocs}
              selectedId={loadedId}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              sortMode={sortMode}
              onSortChange={setSortMode}
              allTags={allTags}
              activeTag={activeTag}
              onTagChange={setActiveTag}
              loading={loading}
              onNewDoc={startNewDoc}
              onSelectDoc={(id) => void selectDoc(id)}
              onDuplicateDoc={(id) => void duplicateDoc(id)}
              onDeleteDoc={(doc) => setPendingDelete(doc)}
              onClose={() => setSidebarOpen(false)}
            />
          </aside>
        </div>
      )}

      <main className="workspace flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pt-3 sm:px-4 sm:pt-4">
        {/* Header action bar */}
        <section aria-label="Document header" className="panel flex shrink-0 flex-wrap items-center gap-2 p-2.5 print:hidden">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open saved documents sidebar"
            className="secondary-button !min-h-[36px] !px-2 lg:hidden"
          >
            <PanelLeft size={14} aria-hidden="true" />
          </button>
          <input
            type="text"
            value={title}
            maxLength={120}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Document title…"
            aria-label="Document title"
            className="form-input !h-9 min-w-[160px] flex-1 text-sm font-semibold"
          />
          {isDirty && (
            <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200 ring-1 ring-amber-400/30">
              Unsaved
            </span>
          )}
          <button
            type="button"
            aria-pressed={isPinned}
            aria-label={isPinned ? 'Unpin document' : 'Pin document'}
            title={isPinned ? 'Pinned to top' : 'Pin to top'}
            onClick={() => setIsPinned((p) => !p)}
            className={`secondary-button !min-h-[36px] !px-2.5 text-xs ${isPinned ? 'border-amber-400/40 bg-amber-500/15 text-amber-200' : ''}`}
          >
            <Pin size={13} aria-hidden="true" />
          </button>

          <div className="inline-flex rounded-lg border border-white/10 bg-[var(--surface-inset)] p-0.5 text-xs" role="group" aria-label="Document view mode">
            {(['write', 'split', 'preview'] as ViewMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={viewMode === mode}
                onClick={() => setViewMode(mode)}
                className={`rounded px-2 py-1 text-[11px] font-medium capitalize ${
                  mode === 'split' ? 'hidden lg:inline-flex' : ''
                } ${viewMode === mode ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'}`}
              >
                {mode}
              </button>
            ))}
          </div>

          {loadedId && (
            <>
              <button
                type="button"
                onClick={() => void duplicateDoc(loadedId)}
                aria-label="Duplicate current document"
                title="Duplicate"
                className="secondary-button !min-h-[36px] !px-2.5 text-xs"
              >
                <Copy size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => activeSummary && setPendingDelete(activeSummary)}
                aria-label="Delete current document"
                title="Delete"
                className="secondary-button !min-h-[36px] !px-2.5 text-xs text-rose-200 hover:bg-rose-400/10"
              >
                <Trash2 size={13} aria-hidden="true" />
              </button>
            </>
          )}

          {/* Export dropdown (NO import!) */}
          <div
            className="relative"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setExportOpen(false);
            }}
          >
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={exportOpen}
              onClick={() => setExportOpen((o) => !o)}
              className="secondary-button !min-h-[36px] !px-2.5 text-xs"
            >
              <Download size={13} aria-hidden="true" /> <span className="hidden sm:inline">Export</span>
            </button>
            {exportOpen && (
              <div role="menu" aria-label="Export document" className="menu absolute right-0 top-[calc(100%+4px)] z-30 w-44 p-1">
                <button type="button" role="menuitem" onClick={handleDownloadTxt} className="menu-item text-xs text-slate-200 hover:bg-white/[0.06]">
                  <Download size={13} aria-hidden="true" /> Download .txt
                </button>
                <button type="button" role="menuitem" onClick={handleDownloadMd} className="menu-item text-xs text-slate-200 hover:bg-white/[0.06]">
                  <Download size={13} aria-hidden="true" /> Download .md
                </button>
                <button type="button" role="menuitem" onClick={handleExportPdf} className="menu-item text-xs text-slate-200 hover:bg-white/[0.06]">
                  <Printer size={13} aria-hidden="true" /> Export PDF
                </button>
                <button type="button" role="menuitem" onClick={() => void copyPlainText()} className="menu-item text-xs text-slate-200 hover:bg-white/[0.06]">
                  {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />} Copy text
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={!canSave}
            onClick={() => void saveDoc()}
            className="send-button inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-white disabled:!cursor-not-allowed disabled:opacity-45"
          >
            <Save size={13} aria-hidden="true" /> {loadedId ? 'Update' : 'Save'}
          </button>
        </section>

        {error && <p role="alert" className="shrink-0 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-100 print:hidden">{error}</p>}
        {statusMsg && <p role="status" className="shrink-0 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100 print:hidden">{statusMsg}</p>}

        {/* Editor & Preview panel */}
        <section aria-label="Document editor" className="panel flex min-h-[320px] flex-1 flex-col overflow-hidden print:border-0 print:bg-white print:shadow-none">
          {/* Formatting & style toolbar */}
          <div className="panel-heading flex shrink-0 flex-wrap items-center gap-1.5 px-2.5 py-1.5 print:hidden">
            <div className="flex flex-wrap items-center gap-0.5" role="group" aria-label="Text formatting">
              <button type="button" className="ghost-button !min-h-[26px] !px-1.5" title="Bold" aria-label="Bold" onClick={() => applyFormat('**', '**', 'bold text')}><Bold size={13} /></button>
              <button type="button" className="ghost-button !min-h-[26px] !px-1.5" title="Italic" aria-label="Italic" onClick={() => applyFormat('*', '*', 'italic text')}><Italic size={13} /></button>
              <button type="button" className="ghost-button !min-h-[26px] !px-1.5" title="Strikethrough" aria-label="Strikethrough" onClick={() => applyFormat('~~', '~~', 'strikethrough')}><Strikethrough size={13} /></button>
              <button type="button" className="ghost-button !min-h-[26px] !px-1.5" title="Heading" aria-label="Heading" onClick={() => applyFormat('\n## ', '', 'Heading')}><Heading2 size={13} /></button>
              <button type="button" className="ghost-button !min-h-[26px] !px-1.5" title="Bullet list" aria-label="Bullet list" onClick={() => applyFormat('\n- ', '', 'Item')}><List size={13} /></button>
              <button type="button" className="ghost-button !min-h-[26px] !px-1.5" title="Numbered list" aria-label="Numbered list" onClick={() => applyFormat('\n1. ', '', 'Step')}><ListOrdered size={13} /></button>
              <button type="button" className="ghost-button !min-h-[26px] !px-1.5" title="Checklist" aria-label="Checklist" onClick={() => applyFormat('\n- [ ] ', '', 'Task')}><CheckSquare size={13} /></button>
              <button type="button" className="ghost-button !min-h-[26px] !px-1.5" title="Inline code" aria-label="Inline code" onClick={() => applyFormat('`', '`', 'code')}><Code size={13} /></button>
              <button type="button" className="ghost-button !min-h-[26px] !px-1.5" title="Quote" aria-label="Quote" onClick={() => applyFormat('\n> ', '', 'Quote')}><Quote size={13} /></button>
              <button type="button" className="ghost-button !min-h-[26px] !px-1.5" title="Link" aria-label="Link" onClick={() => applyFormat('[', '](https://example.com)', 'link text')}><Link2 size={13} /></button>
            </div>

            <span className="h-4 w-px bg-white/10" aria-hidden="true" />

            {/* Letter size (per selection / line block) */}
            <select
              aria-label="Letter size"
              value={fontSize}
              onChange={(e) => {
                const next = e.target.value as DocFontSize;
                setFontSize((curr) => (body.trim() ? curr : next));
                applyBlockSize(next);
              }}
              className="form-input !h-7 w-auto px-2 text-[11px]"
            >
              {FONT_SIZE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value} className="bg-slate-900">{opt.label}</option>
              ))}
            </select>

            {/* Alignment (per selection / line block) */}
            <div className="inline-flex items-center gap-0.5" role="group" aria-label="Text alignment">
              {TEXT_ALIGN_OPTIONS.map((opt) => {
                const Icon =
                  opt.value === 'left'
                    ? AlignLeft
                    : opt.value === 'center'
                      ? AlignCenter
                      : opt.value === 'right'
                        ? AlignRight
                        : AlignJustify;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-label={opt.label}
                    title={`${opt.label} (selection or current line)`}
                    onClick={() => applyBlockAlign(opt.value)}
                    className="ghost-button !min-h-[26px] !px-1.5"
                  >
                    <Icon size={13} aria-hidden="true" />
                  </button>
                );
              })}
            </div>

            <span className="h-4 w-px bg-white/10" aria-hidden="true" />

            {/* Text color swatches */}
            <div className="inline-flex items-center gap-1" role="group" aria-label="Text color">
              {TEXT_COLOR_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={textColor === opt.value}
                  aria-label={`Text color ${opt.label}`}
                  title={opt.label}
                  onClick={() => setTextColor(opt.value)}
                  className={`h-4 w-4 rounded-full border border-slate-500/40 ${opt.swatchClass} ring-2 transition ${
                    textColor === opt.value ? 'ring-white scale-110' : 'ring-transparent opacity-80 hover:opacity-100'
                  }`}
                />
              ))}
            </div>
          </div>

          {/* Write / Split / Preview surface */}
          <div className={`grid min-h-0 flex-1 ${viewMode === 'split' ? 'lg:grid-cols-2 lg:divide-x lg:divide-white/[0.08]' : 'grid-cols-1'} print:hidden`}>
            {(viewMode === 'write' || viewMode === 'split') && (
              <textarea
                ref={textareaRef}
                value={body}
                maxLength={MAX_BODY_CHARS}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Write notes, runbooks, checklists, or Markdown here…"
                aria-label="Document body"
                className={`min-h-[220px] w-full flex-1 resize-none bg-transparent p-3.5 outline-none placeholder:text-slate-500 ${styledTextClasses}`}
              />
            )}
            {(viewMode === 'preview' || viewMode === 'split') && (
              <div
                aria-label="Document preview"
                className={`min-h-[220px] flex-1 overflow-y-auto p-3.5 ${styledTextClasses}`}
              >
                <SafeMarkdown content={body} />
              </div>
            )}
          </div>

          {/* Dedicated clean white printable sheet for PDF export (body only) */}
          <article
            id="apiman-doc-print-sheet"
            className="hidden print:block print:p-6"
            style={{
              fontSize: fontSizePrintPx(fontSize),
              textAlign,
              color: textColorPrintHex(textColor),
            }}
          >
            <SafeMarkdown content={body} />
          </article>

          <div className="flex shrink-0 items-center justify-between border-t border-white/[0.08] px-3 py-1.5 text-[11px] text-slate-400 print:hidden">
            <span>Markdown supported · Safe preview (no raw HTML)</span>
            <span>{body.length.toLocaleString()} / {MAX_BODY_CHARS.toLocaleString()} chars · {wordCount} {wordCount === 1 ? 'word' : 'words'}</span>
          </div>
        </section>

        {/* Tags & Linked Requests */}
        <div className="grid shrink-0 grid-cols-1 gap-3 md:grid-cols-2 print:hidden">
          <section aria-label="Document tags" className="panel space-y-2 p-3 text-xs">
            <h3 className="font-semibold uppercase tracking-wide text-slate-300">Tags ({tags.length}/{MAX_TAGS})</h3>
            <div className="flex gap-1.5">
              <input
                type="text"
                maxLength={32}
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addTag();
                  }
                }}
                placeholder="Add tag (e.g. auth)"
                aria-label="New tag"
                className="form-input !h-8 flex-1 text-xs"
              />
              <button type="button" onClick={addTag} disabled={!tagDraft.trim() || tags.length >= MAX_TAGS} className="secondary-button !min-h-[32px] !px-2.5 text-xs disabled:opacity-45">
                Add
              </button>
            </div>
            {tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {tags.map((tag) => (
                  <span key={tag} className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2 py-0.5 text-[11px] text-sky-200 ring-1 ring-sky-400/30">
                    #{tag}
                    <button type="button" aria-label={`Remove tag ${tag}`} onClick={() => setTags((t) => t.filter((x) => x !== tag))} className="hover:text-white">
                      <X size={10} aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </section>

          <section aria-label="Linked requests" className="panel space-y-2 p-3 text-xs">
            <h3 className="font-semibold uppercase tracking-wide text-slate-300">Linked Requests ({links.length})</h3>
            <div className="flex gap-1.5">
              <select
                aria-label="Select request to link"
                value={selectedLinkKey}
                onChange={(e) => setSelectedLinkKey(e.target.value)}
                className="form-input !h-8 min-w-0 flex-1 text-xs"
              >
                <option value="" className="bg-slate-900">Choose REST or SOAP request…</option>
                {linkableRequests.map((req) => (
                  <option key={`${req.kind}:${req.requestId}`} value={`${req.kind}:${req.requestId}`} className="bg-slate-900">
                    [{req.kind.toUpperCase()}] {req.method} {req.name}
                  </option>
                ))}
              </select>
              <button type="button" onClick={addSelectedLink} disabled={!selectedLinkKey} className="secondary-button !min-h-[32px] !px-2.5 text-xs disabled:opacity-45">
                Link
              </button>
            </div>
            {links.length > 0 && (
              <ul className="space-y-1">
                {links.map((link) => {
                  const canOpen = link.kind === 'rest' ? hasWorkbench : hasSoap;
                  return (
                    <li key={`${link.kind}:${link.requestId}`} className="flex items-center justify-between gap-2 rounded border border-white/10 bg-[var(--surface-inset)] px-2 py-1">
                      <span className="min-w-0 flex-1 truncate">
                        <strong className="mr-1 text-[10px] text-sky-300">{link.kind.toUpperCase()}</strong>
                        {link.method} {link.name}
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={!canOpen}
                          title={canOpen ? `Open in ${link.kind === 'rest' ? 'Workbench' : 'SOAP / XML'}` : 'Feature disabled for your account'}
                          onClick={() => (link.kind === 'rest' ? onOpenRestRequest(link.requestId) : onOpenSoapRequest(link.requestId))}
                          className="ghost-button !min-h-[24px] !px-1.5 text-[11px] disabled:opacity-40"
                        >
                          <ExternalLink size={11} aria-hidden="true" /> Open
                        </button>
                        <button
                          type="button"
                          aria-label={`Unlink ${link.name}`}
                          onClick={() => setLinks((curr) => curr.filter((x) => !(x.kind === link.kind && x.requestId === link.requestId)))}
                          className="rounded p-1 text-slate-400 hover:bg-rose-400/10 hover:text-rose-200"
                        >
                          <X size={11} aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </main>

      <ConfirmModal
        open={pendingDelete !== null}
        title="Delete document?"
        description={pendingDelete ? `Permanently delete "${pendingDelete.title}"?` : ''}
        confirmLabel="Delete document"
        tone="danger"
        busy={deleteBusy}
        onCancel={() => { if (!deleteBusy) setPendingDelete(null); }}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
