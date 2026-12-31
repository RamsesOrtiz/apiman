import { Code2, Search, Trash2 } from 'lucide-react';
import type { HttpMethod } from '../../types';
import { methodStyles, splitUrl, statusMeta } from '../../utils/http';

export function RailSearchBox({
  label,
  placeholder,
  value,
  onChange,
  autoFocus = false,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
}) {
  return (
    <div className="shrink-0 px-3 pb-2">
      <label className="search-box flex items-center gap-2 rounded-md px-2.5">
        <Search size={16} className="shrink-0 text-slate-400" aria-hidden="true" />
        <span className="sr-only">{label}</span>
        <input
          type="search"
          value={value}
          autoFocus={autoFocus}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          className="h-9 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
        />
      </label>
    </div>
  );
}

export function RailResizeHandle({
  width,
  onChange,
  label = 'Resize request sidebar',
  min = 220,
  max = 520,
}: {
  width: number;
  onChange: (width: number) => void;
  label?: string;
  min?: number;
  max?: number;
}) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      title="Drag to resize sidebar (or use Left/Right arrow keys)"
      onPointerDown={(event) => {
        event.preventDefault();
        const startX = event.clientX;
        const startWidth = width;
        const onMove = (moveEvent: PointerEvent) => {
          onChange(Math.min(max, Math.max(min, startWidth + (moveEvent.clientX - startX))));
        };
        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          onChange(Math.max(min, width - 20));
        } else if (event.key === 'ArrowRight') {
          event.preventDefault();
          onChange(Math.min(max, width + 20));
        } else if (event.key === 'Home') {
          event.preventDefault();
          onChange(min);
        } else if (event.key === 'End') {
          event.preventDefault();
          onChange(max);
        }
      }}
      className="w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-sky-400/50 focus-visible:bg-sky-400 focus-visible:outline-none"
    />
  );
}

export function HistoryItemRow({
  method,
  url,
  status,
  timeMs,
  selected,
  wsdlUrl,
  deleteLabel,
  onSelect,
  onDelete,
}: {
  method: HttpMethod;
  url: string;
  status: number;
  timeMs: number;
  selected: boolean;
  wsdlUrl?: string | null;
  deleteLabel: string;
  onSelect: () => void;
  onDelete: () => void;
}) {
  const { host, path } = splitUrl(url);
  const meta = statusMeta(status);
  return (
    <li className="group relative">
      <button
        type="button"
        onClick={onSelect}
        aria-current={selected ? 'true' : undefined}
        className={`history-item flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left ${selected ? 'history-selected' : ''}`}
      >
        <span className={`mt-0.5 w-[52px] shrink-0 rounded px-1 py-0.5 text-center text-[11px] font-bold ring-1 ${methodStyles[method]}`}>
          {method}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-mono text-[13px] text-slate-100" title={url}>
            {path}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-400">
            <span className="min-w-0 truncate">{host}</span>
            <span aria-hidden="true">·</span>
            <span className={`shrink-0 rounded px-1 ring-1 ${meta.className}`}>{status}</span>
            <span className="shrink-0">{timeMs} ms</span>
          </span>
          {wsdlUrl && (
            <span className="mt-0.5 flex items-center gap-1 truncate text-[10px] text-sky-300" title={wsdlUrl}>
              <Code2 size={10} aria-hidden="true" className="shrink-0" />
              <span className="truncate">WSDL</span>
            </span>
          )}
        </span>
      </button>
      <button
        type="button"
        onClick={onDelete}
        aria-label={deleteLabel}
        className="absolute right-2 top-2 hidden rounded p-1 text-slate-400 hover:bg-rose-400/10 hover:text-rose-200 focus-visible:block group-hover:block"
      >
        <Trash2 size={14} aria-hidden="true" />
      </button>
    </li>
  );
}
