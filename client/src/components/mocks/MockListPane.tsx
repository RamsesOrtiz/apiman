import { Plus, Trash2, Webhook } from 'lucide-react';
import type { MockEndpoint } from '../../types';
import { methodStyles } from '../../utils/http';

export function MockListPane({
  mocks,
  limit,
  rateLimitMax,
  rateLimitWindowMs,
  loading,
  selectedId,
  onNew,
  onSelect,
  onToggleActive,
  onDelete,
}: {
  mocks: MockEndpoint[];
  limit: number;
  rateLimitMax: number;
  rateLimitWindowMs: number;
  loading: boolean;
  selectedId: string | null;
  onNew: () => void;
  onSelect: (mock: MockEndpoint) => void;
  onToggleActive: (mock: MockEndpoint) => void;
  onDelete: (mock: MockEndpoint) => void;
}) {
  return (
    <section aria-label="Mock list" className="panel flex min-h-0 flex-col overflow-hidden">
      <div className="panel-heading flex h-11 shrink-0 items-center justify-between gap-2 px-3">
        <h2 className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-300">
          <Webhook size={14} className="text-sky-300" aria-hidden="true" />
          API Mocks ({mocks.length}/{limit})
        </h2>
        <button
          type="button"
          disabled={mocks.length >= limit}
          title={mocks.length >= limit ? `Limit reached (${limit} mocks max)` : 'Create a new mock'}
          onClick={onNew}
          className="secondary-button !min-h-[30px] !px-2.5 text-xs"
        >
          <Plus size={14} aria-hidden="true" /> New
        </button>
      </div>
      <p className="shrink-0 border-b border-white/[0.06] px-3 py-1.5 text-[11px] text-slate-400">
        Rate limit: {rateLimitMax} req / {Math.round(rateLimitWindowMs / 1000)}s · Active while signed in
      </p>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {loading && mocks.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">Loading mocks…</p>
        ) : mocks.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400">
            <p className="text-sm font-medium text-slate-200">No mocks yet</p>
            <p className="mt-1">Configure a mock on the right and click Create Mock.</p>
          </div>
        ) : (
          <ul className="space-y-1.5">
            {mocks.map((mock) => (
              <li
                key={mock.id}
                className={`rounded-lg border p-2 ${
                  selectedId === mock.id ? 'border-sky-400/45 bg-sky-500/10' : 'border-white/10 bg-[var(--surface-inset)]'
                }`}
              >
                <button type="button" onClick={() => onSelect(mock)} className="flex w-full items-center gap-2 text-left">
                  <span className={`w-[48px] shrink-0 rounded px-1 py-0.5 text-center text-[10px] font-bold ring-1 ${methodStyles[mock.method]}`}>
                    {mock.method}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-mono text-xs text-slate-100">{mock.name}</span>
                  <span className="shrink-0 rounded bg-slate-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-slate-200">
                    {mock.statusCode}
                  </span>
                </button>
                <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-400">
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={mock.isActive}
                      aria-label={`Active mock ${mock.method} ${mock.name}`}
                      onChange={() => onToggleActive(mock)}
                      className="accent-emerald-400"
                    />
                    <span className={mock.isActive ? 'text-emerald-300' : 'text-slate-500'}>
                      {mock.isActive ? 'Active' : 'Inactive'}
                    </span>
                  </label>
                  <span className="ml-auto">{mock.hitCount} hit{mock.hitCount === 1 ? '' : 's'}</span>
                  <button
                    type="button"
                    aria-label={`Delete mock ${mock.method} ${mock.name}`}
                    onClick={() => onDelete(mock)}
                    className="rounded p-1 text-slate-400 hover:bg-rose-400/10 hover:text-rose-200"
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
