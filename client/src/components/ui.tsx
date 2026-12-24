import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { Info, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import type { KeyValueRow } from '../types';

export function PrivateNetworkControl({ allowed, onChange }: { allowed: boolean; onChange: (value: boolean) => void }) {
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

export function IconButton({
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

export function TabList<T extends string>({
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

export function KeyValueEditor({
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
            <li key={row.id} className={`kv-grid kv-row px-3${row.enabled ? '' : ' kv-disabled'}`}>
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
