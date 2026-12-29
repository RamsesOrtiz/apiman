import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Maximize2, X } from 'lucide-react';
import { ModalFrame } from '../Modal';

export interface MonitorRunPoint {
  id: string;
  monitorId: string;
  statusCode: number | null;
  timeMs: number;
  outcome: 'passed' | 'failed' | 'error';
  error: string | null;
  checkedAt: string;
}

const COMPACT_LIMIT = 25;
const STEP_PX = 28;
const EXPANDED_HEIGHT = 260;
const PAD_LEFT = 52;
const PAD_RIGHT = 20;
const PAD_TOP = 18;
const PAD_BOTTOM = 38;

function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function formatFullTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}

export function MonitorTimelineChart({
  runs,
  monitorName,
}: {
  runs: MonitorRunPoint[];
  monitorName: string;
}) {
  const titleId = useId();
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const [expanded, setExpanded] = useState(false);
  const [failuresOnly, setFailuresOnly] = useState(false);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);

  const orderedAll = useMemo(() => [...runs].reverse(), [runs]);
  const compactRuns = useMemo(() => [...runs.slice(0, COMPACT_LIMIT)].reverse(), [runs]);
  const failureCount = useMemo(
    () => orderedAll.filter((r) => r.outcome !== 'passed').length,
    [orderedAll],
  );

  const selectedRun = useMemo(() => {
    if (!selectedRunId) return orderedAll[orderedAll.length - 1] ?? null;
    return orderedAll.find((r) => r.id === selectedRunId) ?? orderedAll[orderedAll.length - 1] ?? null;
  }, [orderedAll, selectedRunId]);

  useEffect(() => {
    if (!expanded) return;
    const el = scrollRef.current;
    if (el) {
      el.scrollLeft = el.scrollWidth;
    }
  }, [expanded, orderedAll.length]);

  if (orderedAll.length === 0) {
    return (
      <div className="grid h-16 place-items-center rounded-lg border border-dashed border-white/10 text-[11px] text-slate-500">
        No checks recorded yet
      </div>
    );
  }

  // Compact SVG geometry
  const compactW = 320;
  const compactH = 56;
  const compactPad = 6;
  const compactMaxMs = Math.max(20, ...compactRuns.map((r) => r.timeMs));
  const compactPoints = compactRuns
    .map((r, i) => {
      const x =
        compactRuns.length === 1
          ? compactW / 2
          : compactPad + (i / (compactRuns.length - 1)) * (compactW - compactPad * 2);
      const y = compactH - compactPad - (r.timeMs / compactMaxMs) * (compactH - compactPad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  // Expanded SVG geometry
  const maxMs = Math.max(20, ...orderedAll.map((r) => r.timeMs));
  const plotH = EXPANDED_HEIGHT - PAD_TOP - PAD_BOTTOM;
  const innerW = Math.max(520, (orderedAll.length - 1) * STEP_PX + PAD_RIGHT + 20);
  const svgW = PAD_LEFT + innerW;
  const xFor = (i: number) =>
    orderedAll.length === 1
      ? PAD_LEFT + (innerW - PAD_RIGHT) / 2
      : PAD_LEFT + 10 + i * STEP_PX;
  const yFor = (ms: number) => PAD_TOP + plotH - (ms / maxMs) * plotH;

  const polylinePoints = orderedAll.map((r, i) => `${xFor(i).toFixed(1)},${yFor(r.timeMs).toFixed(1)}`).join(' ');
  const yTicks = [0, Math.round(maxMs / 2), maxMs];
  const tickEvery = orderedAll.length <= 12 ? 1 : orderedAll.length <= 40 ? 4 : 6;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
        <span>
          {runs.length > COMPACT_LIMIT
            ? `Last ${COMPACT_LIMIT} of ${runs.length} checks`
            : `${orderedAll.length} ${orderedAll.length === 1 ? 'check' : 'checks'}`}
          {' · '}max {compactMaxMs} ms
        </span>
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-sky-300 hover:bg-sky-400/10"
          aria-label={`Expand timeline graph for ${monitorName}`}
        >
          <Maximize2 size={11} aria-hidden="true" /> Expand
        </button>
      </div>

      <svg
        role="img"
        aria-label={`Latency sparkline for ${compactRuns.length} checks`}
        viewBox={`0 0 ${compactW} ${compactH}`}
        className="h-16 w-full rounded-lg border border-white/10 bg-[var(--surface-inset)]"
      >
        <title>Monitor latency sparkline (max {compactMaxMs} ms)</title>
        <polyline fill="none" stroke="rgba(56,189,248,0.9)" strokeWidth="2" points={compactPoints} />
        {compactRuns.map((r, i) => {
          const x =
            compactRuns.length === 1
              ? compactW / 2
              : compactPad + (i / (compactRuns.length - 1)) * (compactW - compactPad * 2);
          const y = compactH - compactPad - (r.timeMs / compactMaxMs) * (compactH - compactPad * 2);
          return (
            <circle
              key={r.id}
              cx={x}
              cy={y}
              r="2.5"
              fill={r.outcome === 'passed' ? 'rgb(52,211,153)' : 'rgb(251,113,133)'}
            />
          );
        })}
      </svg>

      <ModalFrame
        open={expanded}
        role="dialog"
        labelledBy={titleId}
        onClose={() => setExpanded(false)}
        initialFocusRef={closeBtnRef}
        className="panel flex max-h-[min(86dvh,640px)] w-full max-w-5xl flex-col overflow-hidden shadow-2xl"
      >
        <header className="panel-heading flex h-12 shrink-0 items-center justify-between gap-2 px-4">
          <h2 id={titleId} className="truncate font-semibold text-slate-100">
            Monitor Timeline — <span className="font-normal text-slate-300">{monitorName}</span>
          </h2>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-md border border-white/10 bg-[var(--surface-inset)] p-0.5 text-[11px]" role="group" aria-label="Timeline highlight mode">
              <button
                type="button"
                aria-pressed={!failuresOnly}
                onClick={() => setFailuresOnly(false)}
                className={`rounded px-2 py-0.5 font-medium ${!failuresOnly ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'}`}
              >
                All checks ({orderedAll.length})
              </button>
              <button
                type="button"
                aria-pressed={failuresOnly}
                onClick={() => setFailuresOnly(true)}
                className={`rounded px-2 py-0.5 font-medium ${failuresOnly ? 'bg-rose-500/30 text-rose-100' : 'text-slate-400 hover:text-slate-200'}`}
              >
                Failures only ({failureCount})
              </button>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              aria-label="Close monitor timeline"
              onClick={() => setExpanded(false)}
              className="icon-button"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-xs">
          <p className="text-[11px] text-slate-400">
            Showing {orderedAll.length} retained checks (scroll horizontally to inspect older runs). Red bands mark failures or errors.
          </p>

          <div
            ref={scrollRef}
            data-testid="monitor-timeline-scroll"
            className="w-full overflow-x-auto rounded-lg border border-white/10 bg-[var(--surface-inset)] p-2"
          >
            <svg
              role="img"
              aria-label={`Expanded latency timeline for ${orderedAll.length} checks`}
              width={svgW}
              height={EXPANDED_HEIGHT}
              viewBox={`0 0 ${svgW} ${EXPANDED_HEIGHT}`}
              className="block"
            >
              {/* Y-axis horizontal guide lines & ticks */}
              {yTicks.map((tick) => {
                const y = yFor(tick);
                return (
                  <g key={tick}>
                    <line
                      x1={PAD_LEFT}
                      x2={svgW - PAD_RIGHT}
                      y1={y}
                      y2={y}
                      stroke="rgba(148,163,184,0.16)"
                      strokeDasharray={tick === 0 ? undefined : '4 4'}
                    />
                    <text x={PAD_LEFT - 8} y={y + 4} textAnchor="end" fontSize="10" fill="rgb(148,163,184)">
                      {tick} ms
                    </text>
                  </g>
                );
              })}

              {/* Failure highlight bands */}
              {orderedAll.map((r, i) => {
                if (r.outcome === 'passed') return null;
                const x = xFor(i);
                return (
                  <rect
                    key={`fail-${r.id}`}
                    x={x - STEP_PX / 2}
                    y={PAD_TOP}
                    width={STEP_PX}
                    height={plotH}
                    fill="rgba(244,63,94,0.16)"
                  />
                );
              })}

              {/* Latency line */}
              <polyline
                fill="none"
                stroke={failuresOnly ? 'rgba(56,189,248,0.28)' : 'rgba(56,189,248,0.9)'}
                strokeWidth="2"
                points={polylinePoints}
              />

              {/* X-axis timestamps */}
              {orderedAll.map((r, i) => {
                if (i % tickEvery !== 0 && i !== orderedAll.length - 1) return null;
                const x = xFor(i);
                return (
                  <text key={`tick-${r.id}`} x={x} y={EXPANDED_HEIGHT - 12} textAnchor="middle" fontSize="10" fill="rgb(148,163,184)">
                    {formatShortTime(r.checkedAt)}
                  </text>
                );
              })}

              {/* Interactive points */}
              {orderedAll.map((r, i) => {
                const x = xFor(i);
                const y = yFor(r.timeMs);
                const isFailed = r.outcome !== 'passed';
                const isSelected = selectedRun?.id === r.id;
                const dimmed = failuresOnly && !isFailed;
                return (
                  <g
                    key={r.id}
                    tabIndex={0}
                    role="button"
                    aria-label={`${r.outcome} ${r.timeMs} ms at ${formatFullTime(r.checkedAt)}`}
                    onClick={() => setSelectedRunId(r.id)}
                    onMouseEnter={() => setSelectedRunId(r.id)}
                    onFocus={() => setSelectedRunId(r.id)}
                    className="cursor-pointer outline-none"
                    opacity={dimmed ? 0.2 : 1}
                  >
                    <title>
                      {`${formatFullTime(r.checkedAt)} | ${r.outcome.toUpperCase()} | HTTP ${r.statusCode ?? '—'} | ${r.timeMs} ms${r.error ? ` | ${r.error}` : ''}`}
                    </title>
                    <circle
                      cx={x}
                      cy={y}
                      r={isSelected ? 5.5 : 3.5}
                      fill={isFailed ? 'rgb(251,113,133)' : 'rgb(52,211,153)'}
                      stroke={isSelected ? 'white' : 'transparent'}
                      strokeWidth="1.5"
                    />
                  </g>
                );
              })}
            </svg>
          </div>

          {selectedRun && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-white/10 bg-[var(--surface-inset)] px-3 py-2 text-xs">
              <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ring-1 ${
                selectedRun.outcome === 'passed'
                  ? 'bg-emerald-500/15 text-emerald-200 ring-emerald-400/30'
                  : 'bg-rose-500/15 text-rose-200 ring-rose-400/30'
              }`}>
                {selectedRun.outcome}
              </span>
              <span className="text-slate-300">{formatFullTime(selectedRun.checkedAt)}</span>
              <span className="text-slate-400">HTTP <strong className="text-slate-100">{selectedRun.statusCode ?? '—'}</strong></span>
              <span className="text-slate-400">Time <strong className="text-slate-100">{selectedRun.timeMs} ms</strong></span>
              {selectedRun.error && <span className="truncate text-rose-200">{selectedRun.error}</span>}
            </div>
          )}
        </div>
      </ModalFrame>
    </div>
  );
}
