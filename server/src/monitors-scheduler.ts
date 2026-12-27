import process from 'node:process';
import { db } from './db.js';
import { runMonitorCheck } from './routes/monitors.js';

const TICK_INTERVAL_MS = 15_000;

/**
 * Lightweight background scheduler for active, session-gated health monitors.
 * Skipped when APIMAN_MONITORS_SCHEDULER=off (e.g. deterministic tests).
 */
export function startMonitorScheduler(): () => void {
  if (process.env.APIMAN_MONITORS_SCHEDULER === 'off') {
    return () => undefined;
  }

  let running = false;
  const controller = new AbortController();

  const timer = setInterval(() => {
    if (running || controller.signal.aborted) return;
    running = true;
    void (async () => {
      try {
        const nowMs = Date.now();
        const dueRows = db
          .prepare(
            `SELECT m.id, m.interval_sec AS intervalSec, m.last_checked_at AS lastCheckedAt
             FROM monitors m
             WHERE m.is_active = 1
               AND EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = m.owner_user_id AND s.expires_at > ?)`,
          )
          .all(nowMs) as Array<{ id: string; intervalSec: number; lastCheckedAt: string | null }>;

        for (const row of dueRows) {
          if (controller.signal.aborted) break;
          const lastMs = row.lastCheckedAt ? Date.parse(row.lastCheckedAt) : 0;
          if (!Number.isFinite(lastMs) || nowMs - lastMs >= row.intervalSec * 1000) {
            await runMonitorCheck(row.id, { requireActiveSession: true, signal: controller.signal });
          }
        }
      } catch {
        /* swallow transient scheduler errors to keep server healthy */
      } finally {
        running = false;
      }
    })();
  }, TICK_INTERVAL_MS);

  timer.unref();
  return () => {
    controller.abort();
    clearInterval(timer);
  };
}
