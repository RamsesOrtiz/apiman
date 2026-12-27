export function LoadTestMetrics({
  totalRequests,
  successRate,
  rps,
  avgMs,
  p95Ms,
  errorTotal,
}: {
  totalRequests: number;
  successRate: number;
  rps: number;
  avgMs: number;
  p95Ms: number;
  errorTotal: number;
}) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
      <div className="rounded-lg border border-white/10 bg-[var(--surface-inset)] p-2.5">
        <p className="text-[10px] uppercase tracking-wide text-slate-400">Requests</p>
        <p className="mt-0.5 text-base font-semibold text-slate-100">{totalRequests}</p>
      </div>
      <div className="rounded-lg border border-white/10 bg-[var(--surface-inset)] p-2.5">
        <p className="text-[10px] uppercase tracking-wide text-slate-400">Success</p>
        <p className="mt-0.5 text-base font-semibold text-emerald-300">{successRate}%</p>
      </div>
      <div className="rounded-lg border border-white/10 bg-[var(--surface-inset)] p-2.5">
        <p className="text-[10px] uppercase tracking-wide text-slate-400">RPS</p>
        <p className="mt-0.5 text-base font-semibold text-sky-300">{rps}</p>
      </div>
      <div className="rounded-lg border border-white/10 bg-[var(--surface-inset)] p-2.5">
        <p className="text-[10px] uppercase tracking-wide text-slate-400">Avg ms</p>
        <p className="mt-0.5 text-base font-semibold text-slate-100">{avgMs}</p>
      </div>
      <div className="rounded-lg border border-white/10 bg-[var(--surface-inset)] p-2.5">
        <p className="text-[10px] uppercase tracking-wide text-slate-400">p95 ms</p>
        <p className="mt-0.5 text-base font-semibold text-amber-200">{p95Ms}</p>
      </div>
      <div className="rounded-lg border border-white/10 bg-[var(--surface-inset)] p-2.5">
        <p className="text-[10px] uppercase tracking-wide text-slate-400">Errors</p>
        <p className={`mt-0.5 text-base font-semibold ${errorTotal > 0 ? 'text-rose-300' : 'text-slate-200'}`}>
          {errorTotal}
        </p>
      </div>
    </div>
  );
}
