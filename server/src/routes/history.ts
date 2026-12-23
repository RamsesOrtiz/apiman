import process from 'node:process';
import type { Hono } from 'hono';
import { writeAudit } from '../auth.js';
import { decryptAuthConfig, redactAuthConfig } from '../auth-config.js';
import { db } from '../db.js';
import { isSensitiveHeader } from '../security.js';
import type { ProxyAuthConfig } from '../types.js';
import { apiError, historyLimit, type KV } from './shared.js';

function formatAuthForText(auth: ProxyAuthConfig): string {
  if (auth.type === 'none') return '(none)';
  if (auth.type === 'bearer') return `Bearer ${auth.token}`;
  if (auth.type === 'basic') return `Basic ${auth.username}:${auth.password}`;
  return `API Key (${auth.headerName}: ${auth.value})`;
}

export function registerHistoryRoutes(api: Hono<{ Variables: { userId: string } }>): void {
  api.get('/history', (c) => {
    const uid = c.get('userId');
    const requested = Number(c.req.query('limit') ?? historyLimit());
    const limit = Number.isFinite(requested) ? Math.max(1, Math.min(historyLimit(), Math.floor(requested))) : historyLimit();
    const rows = db
      .prepare('SELECT id, method, url, response_status AS responseStatus, response_time_ms AS responseTimeMs, created_at AS createdAt FROM request_history WHERE user_id=? ORDER BY created_at DESC, rowid DESC LIMIT ?')
      .all(uid, limit);
    return c.json(rows);
  });

  api.get('/history/export', (c) => {
    const uid = c.get('userId');
    const rawFormat = (c.req.query('format') ?? 'json').toLowerCase();
    if (rawFormat !== 'json' && rawFormat !== 'txt') {
      return apiError(c, 'Export format must be json or txt.', 400);
    }
    const format: 'json' | 'txt' = rawFormat;
    const redact = c.req.query('redact') === 'true';
    const maxBytesRaw = Number(process.env.APIMAN_HISTORY_EXPORT_MAX_BYTES);
    const maxExportBytes = Number.isFinite(maxBytesRaw) && maxBytesRaw > 0 ? Math.floor(maxBytesRaw) : 10 * 1024 * 1024;

    const rows = db
      .prepare(
        `SELECT id, method, url, headers_json AS headersJson, body, allow_private_network AS allowPrivateNetwork,
        auth_encrypted AS authEncrypted, response_status AS responseStatus, response_status_text AS responseStatusText,
        response_time_ms AS responseTimeMs, response_size_bytes AS responseSizeBytes, response_headers_json AS responseHeadersJson,
        response_body AS responseBody, response_body_truncated AS responseBodyTruncated, created_at AS createdAt
        FROM request_history WHERE user_id=? ORDER BY created_at DESC, rowid DESC LIMIT ?`,
      )
      .all(uid, historyLimit()) as Array<{
      id: string;
      method: string;
      url: string;
      headersJson: string;
      body: string;
      allowPrivateNetwork: number;
      authEncrypted: string | null;
      responseStatus: number;
      responseStatusText: string;
      responseTimeMs: number;
      responseSizeBytes: number;
      responseHeadersJson: string;
      responseBody: string;
      responseBodyTruncated: number;
      createdAt: string;
    }>;

    const entries = rows.map((row) => {
      const parsedReqHeaders = JSON.parse(row.headersJson) as KV[];
      const parsedResHeaders = JSON.parse(row.responseHeadersJson) as Record<string, string>;
      const decodedAuth = decryptAuthConfig(row.authEncrypted).auth;
      const customSecretHeader = decodedAuth.type === 'api-key' ? decodedAuth.headerName.trim().toLowerCase() : '';
      const shouldRedactHeader = (key: string) =>
        isSensitiveHeader(key) || (customSecretHeader.length > 0 && key.trim().toLowerCase() === customSecretHeader);

      const reqHeaders = redact
        ? parsedReqHeaders.map((header) => (shouldRedactHeader(header.key) ? { ...header, value: '[REDACTED]' } : header))
        : parsedReqHeaders;
      const resHeaders = redact
        ? Object.fromEntries(Object.entries(parsedResHeaders).map(([key, value]) => [key, shouldRedactHeader(key) ? '[REDACTED]' : value]))
        : parsedResHeaders;
      const auth = redact ? redactAuthConfig(decodedAuth) : decodedAuth;
      return {
        id: row.id,
        method: row.method,
        url: row.url,
        headers: reqHeaders,
        auth,
        body: row.body,
        allowPrivateNetwork: row.allowPrivateNetwork === 1,
        response: {
          status: row.responseStatus,
          statusText: row.responseStatusText,
          timeMs: row.responseTimeMs,
          sizeBytes: row.responseSizeBytes,
          headers: resHeaders,
          body: row.responseBody,
          truncated: row.responseBodyTruncated === 1,
        },
        createdAt: row.createdAt,
      };
    });

    const exportedAt = new Date().toISOString();
    const chunks: string[] = [];
    let totalBytes = 0;
    const appendChunk = (chunk: string): boolean => {
      totalBytes += Buffer.byteLength(chunk, 'utf8');
      if (totalBytes > maxExportBytes) return false;
      chunks.push(chunk);
      return true;
    };

    if (format === 'json') {
      const header = `{\n  "exportedAt": ${JSON.stringify(exportedAt)},\n  "version": 1,\n  "count": ${entries.length},\n  "redacted": ${redact},\n  "entries": [`;
      if (!appendChunk(header)) {
        return apiError(c, 'Export payload exceeds the maximum allowed size. Delete old history entries and try again.', 413);
      }
      for (let index = 0; index < entries.length; index += 1) {
        const entryJson = JSON.stringify(entries[index], null, 2)
          .split('\n')
          .map((line) => `    ${line}`)
          .join('\n');
        const piece = `${index === 0 ? '\n' : ',\n'}${entryJson}`;
        if (!appendChunk(piece)) {
          return apiError(c, 'Export payload exceeds the maximum allowed size. Delete old history entries and try again.', 413);
        }
      }
      if (!appendChunk(entries.length ? '\n  ]\n}' : ']\n}')) {
        return apiError(c, 'Export payload exceeds the maximum allowed size. Delete old history entries and try again.', 413);
      }
    } else {
      const header = [
        'APIman Request History Export',
        `Exported at: ${exportedAt}`,
        `Entries: ${entries.length}`,
        `Sensitive headers redacted: ${redact ? 'Yes' : 'No'}`,
        '',
      ].join('\n\n');
      if (!appendChunk(header)) {
        return apiError(c, 'Export payload exceeds the maximum allowed size. Delete old history entries and try again.', 413);
      }
      if (entries.length === 0) {
        if (!appendChunk('\n\n(No history entries)')) {
          return apiError(c, 'Export payload exceeds the maximum allowed size. Delete old history entries and try again.', 413);
        }
      } else {
        for (let index = 0; index < entries.length; index += 1) {
          const entry = entries[index]!;
          const reqHeaderLines = entry.headers.length
            ? entry.headers.map((h) => `  ${h.enabled ? '' : '[disabled] '}${h.key}: ${h.value}`).join('\n')
            : '  (none)';
          const resHeaderLines = Object.keys(entry.response.headers).length
            ? Object.entries(entry.response.headers).map(([key, value]) => `  ${key}: ${value}`).join('\n')
            : '  (none)';
          const section = [
            `=== Entry ${index + 1} | ${entry.createdAt} ===`,
            `Request: ${entry.method} ${entry.url}`,
            `Private network: ${entry.allowPrivateNetwork ? 'Allowed' : 'Blocked'}`,
            `Auth: ${formatAuthForText(entry.auth)}`,
            `Request headers:\n${reqHeaderLines}`,
            `Request body:\n${entry.body || '(empty)'}`,
            `Response: ${entry.response.status} ${entry.response.statusText} (${entry.response.timeMs} ms, ${entry.response.sizeBytes} bytes)${entry.response.truncated ? ' [TRUNCATED]' : ''}`,
            `Response headers:\n${resHeaderLines}`,
            `Response body:\n${entry.response.body || '(empty)'}`,
          ].join('\n');
          if (!appendChunk(`\n\n${section}`)) {
            return apiError(c, 'Export payload exceeds the maximum allowed size. Delete old history entries and try again.', 413);
          }
        }
      }
    }

    const payload = chunks.join('');

    writeAudit('history.exported', uid, uid, { format, count: entries.length, redact });
    const dateStamp = exportedAt.slice(0, 10);
    c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Content-Type', format === 'json' ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8');
    c.header('Content-Disposition', `attachment; filename="apiman-history-${dateStamp}.${format}"`);
    return c.body(payload, 200);
  });

  api.get('/history/:id', (c) => {
    const row = db
      .prepare(
        `SELECT id, method, url, headers_json AS headersJson, body, allow_private_network AS allowPrivateNetwork,
        auth_encrypted AS authEncrypted, response_status AS responseStatus, response_status_text AS responseStatusText,
        response_time_ms AS responseTimeMs, response_size_bytes AS responseSizeBytes, response_headers_json AS responseHeadersJson,
        response_body AS responseBody, response_body_truncated AS responseBodyTruncated, created_at AS createdAt
        FROM request_history WHERE id=? AND user_id=?`,
      )
      .get(c.req.param('id'), c.get('userId')) as
      | (Record<string, unknown> & { headersJson: string; responseHeadersJson: string; authEncrypted: string | null })
      | undefined;
    if (!row) return apiError(c, 'History entry not found.', 404);
    const { headersJson, responseHeadersJson, authEncrypted, ...rest } = row;
    const decodedAuth = decryptAuthConfig(authEncrypted);
    return c.json({
      ...rest,
      ...decodedAuth,
      headers: JSON.parse(headersJson),
      response: {
        status: row.responseStatus,
        statusText: row.responseStatusText,
        timeMs: row.responseTimeMs,
        sizeBytes: row.responseSizeBytes,
        headers: JSON.parse(responseHeadersJson),
        body: row.responseBody,
      },
    });
  });

  api.delete('/history', (c) => {
    db.prepare('DELETE FROM request_history WHERE user_id=?').run(c.get('userId'));
    return c.json({ ok: true });
  });

  api.delete('/history/:id', (c) => {
    const result = db.prepare('DELETE FROM request_history WHERE id=? AND user_id=?').run(c.req.param('id'), c.get('userId'));
    return result.changes ? c.json({ ok: true }) : apiError(c, 'History entry not found.', 404);
  });
}
