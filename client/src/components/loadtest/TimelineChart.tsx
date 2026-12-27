export interface LoadTestBucket {
  second: number;
  requests: number;
  succeeded: number;
  failed: number;
  errors: number;
  avgMs: number;
  p95Ms: number;
  rps: number;
}

const CHART_WIDTH = 640;
const CHART_HEIGHT = 240;
const PAD_LEFT = 46;
const PAD_RIGHT = 46;
const PAD_TOP = 20;
const PAD_BOTTOM = 30;
const PLOT_W = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_H = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

export function TimelineChart({
  buckets,
  durationSec,
  running,
  mode,
}: {
  buckets: LoadTestBucket[];
  durationSec: number;
  running: boolean;
  mode: 'combined' | 'throughput' | 'latency';
}) {
  const safeDuration = Math.max(1, durationSec, buckets.length > 0 ? buckets[buckets.length - 1]!.second : 1);
  const maxRps = Math.max(4, ...buckets.map((b) => b.requests));
  const maxLatency = Math.max(50, ...buckets.map((b) => Math.max(b.p95Ms, b.avgMs)));

  const xForSecond = (sec: number) => PAD_LEFT + ((sec - 0.5) / safeDuration) * PLOT_W;
  const yForRps = (rps: number) => PAD_TOP + PLOT_H - (rps / maxRps) * PLOT_H;
  const yForLatency = (ms: number) => PAD_TOP + PLOT_H - (ms / maxLatency) * PLOT_H;

  const barWidth = Math.max(4, Math.min(28, (PLOT_W / safeDuration) * 0.62));
  const gridSteps = [0, 0.25, 0.5, 0.75, 1];
  const tickCount = Math.min(safeDuration, 6);
  const xTicks = Array.from({ length: tickCount }, (_, i) => {
    const sec = Math.max(1, Math.round(((i + 1) / tickCount) * safeDuration));
    return sec;
  }).filter((v, idx, arr) => arr.indexOf(v) === idx);

  const avgPoints = buckets.map((b) => `${xForSecond(b.second).toFixed(1)},${yForLatency(b.avgMs).toFixed(1)}`).join(' ');
  const p95Points = buckets.map((b) => `${xForSecond(b.second).toFixed(1)},${yForLatency(b.p95Ms).toFixed(1)}`).join(' ');

  const showThroughput = mode === 'combined' || mode === 'throughput';
  const showLatency = mode === 'combined' || mode === 'latency';

  const summaryText =
    buckets.length === 0
      ? `Empty load test timeline chart for a ${safeDuration}-second run.`
      : `Load test timeline with ${buckets.length} second(s) recorded, peak ${Math.max(...buckets.map((b) => b.requests))} requests per second, peak p95 latency ${Math.round(Math.max(...buckets.map((b) => b.p95Ms)))} ms.`;

  return (
    <div className="relative w-full">
      <svg
        role="img"
        aria-label={summaryText}
        viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
        className="h-auto w-full rounded-lg border border-white/10 bg-[var(--surface-inset)]"
      >
        <title>{summaryText}</title>

        {/* Horizontal gridlines */}
        {gridSteps.map((ratio) => {
          const y = PAD_TOP + PLOT_H * (1 - ratio);
          return (
            <g key={ratio}>
              <line
                x1={PAD_LEFT}
                y1={y}
                x2={CHART_WIDTH - PAD_RIGHT}
                y2={y}
                stroke="rgba(148,163,184,0.16)"
                strokeDasharray={ratio === 0 ? undefined : '3 3'}
              />
              {showThroughput && (
                <text
                  x={PAD_LEFT - 6}
                  y={y + 3}
                  textAnchor="end"
                  fill="rgba(148,163,184,0.75)"
                  fontSize="10"
                >
                  {Math.round(maxRps * ratio)}
                </text>
              )}
              {showLatency && (
                <text
                  x={CHART_WIDTH - PAD_RIGHT + 6}
                  y={y + 3}
                  textAnchor="start"
                  fill="rgba(56,189,248,0.8)"
                  fontSize="10"
                >
                  {Math.round(maxLatency * ratio)}ms
                </text>
              )}
            </g>
          );
        })}

        {/* X axis ticks */}
        {xTicks.map((sec) => (
          <text
            key={sec}
            x={xForSecond(sec)}
            y={CHART_HEIGHT - 10}
            textAnchor="middle"
            fill="rgba(148,163,184,0.75)"
            fontSize="10"
          >
            {sec}s
          </text>
        ))}

        {/* Empty baseline prompt */}
        {buckets.length === 0 && (
          <g>
            <line
              x1={PAD_LEFT}
              y1={PAD_TOP + PLOT_H}
              x2={CHART_WIDTH - PAD_RIGHT}
              y2={PAD_TOP + PLOT_H}
              stroke="rgba(56,189,248,0.28)"
              strokeWidth="1.5"
            />
            <text
              x={CHART_WIDTH / 2}
              y={PAD_TOP + PLOT_H / 2}
              textAnchor="middle"
              fill="rgba(148,163,184,0.85)"
              fontSize="12"
            >
              {running ? 'Waiting for first second of telemetry…' : 'Start a load test to see live requests/sec and latency'}
            </text>
          </g>
        )}

        {/* Throughput bars (succeeded + failed/errors stacked) */}
        {showThroughput &&
          buckets.map((b) => {
            const cx = xForSecond(b.second);
            const totalTop = yForRps(b.requests);
            const errCount = b.failed + b.errors;
            const errHeight = Math.max(0, (errCount / maxRps) * PLOT_H);
            const okHeight = Math.max(0, (b.succeeded / maxRps) * PLOT_H);
            const okTop = PAD_TOP + PLOT_H - okHeight;
            return (
              <g key={b.second}>
                {okHeight > 0 && (
                  <rect
                    x={cx - barWidth / 2}
                    y={okTop}
                    width={barWidth}
                    height={okHeight}
                    rx="2"
                    fill="rgba(52,211,153,0.45)"
                    stroke="rgba(52,211,153,0.8)"
                    strokeWidth="0.75"
                    className="transition-all duration-300 motion-reduce:transition-none"
                  />
                )}
                {errHeight > 0 && (
                  <rect
                    x={cx - barWidth / 2}
                    y={totalTop}
                    width={barWidth}
                    height={errHeight}
                    rx="2"
                    fill="rgba(251,113,133,0.55)"
                    stroke="rgba(251,113,133,0.9)"
                    strokeWidth="0.75"
                    className="transition-all duration-300 motion-reduce:transition-none"
                  />
                )}
              </g>
            );
          })}

        {/* Latency lines */}
        {showLatency && buckets.length > 0 && (
          <>
            <polyline
              fill="none"
              stroke="rgba(251,191,36,0.9)"
              strokeWidth="1.75"
              strokeDasharray="4 3"
              points={p95Points}
              className="transition-all duration-300 motion-reduce:transition-none"
            />
            <polyline
              fill="none"
              stroke="rgba(56,189,248,0.95)"
              strokeWidth="2"
              points={avgPoints}
              className="transition-all duration-300 motion-reduce:transition-none"
            />
            {buckets.map((b) => (
              <circle
                key={`dot-${b.second}`}
                cx={xForSecond(b.second)}
                cy={yForLatency(b.avgMs)}
                r="2.5"
                fill="rgb(56,189,248)"
                className="transition-all duration-300 motion-reduce:transition-none"
              />
            ))}
          </>
        )}
      </svg>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
        <div className="flex flex-wrap items-center gap-3">
          {showThroughput && (
            <>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-2 w-2 rounded-sm bg-emerald-400/70" aria-hidden="true" /> OK req/s
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-2 w-2 rounded-sm bg-rose-400/80" aria-hidden="true" /> Failed/err req/s
              </span>
            </>
          )}
          {showLatency && (
            <>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-0.5 w-3 bg-sky-400" aria-hidden="true" /> Avg ms
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-0.5 w-3 border-t border-dashed border-amber-400" aria-hidden="true" /> p95 ms
              </span>
            </>
          )}
        </div>
        <span>{running ? 'Streaming live…' : buckets.length > 0 ? `${buckets.length}s captured` : 'Idle'}</span>
      </div>
    </div>
  );
}
