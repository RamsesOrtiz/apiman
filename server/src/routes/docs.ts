import crypto from 'node:crypto';
import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { writeAudit } from '../auth.js';
import { db } from '../db.js';
import { requireFeature } from '../features.js';
import { apiError, docsMaxPerUser, isPlainObject, isValidName, parseBody } from './shared.js';

const MAX_BODY_CHARS = 50_000;
const MAX_TAGS = 10;
const MAX_TAG_LEN = 32;
const MAX_LINKS = 20;

const FONT_SIZES = new Set(['sm', 'base', 'lg', 'xl']);
const TEXT_ALIGNS = new Set(['left', 'center', 'right', 'justify']);
const TEXT_COLORS = new Set(['default', 'sky', 'emerald', 'amber', 'rose', 'violet', 'muted']);

type DocFontSize = 'sm' | 'base' | 'lg' | 'xl';
type DocTextAlign = 'left' | 'center' | 'right' | 'justify';
type DocTextColor = 'default' | 'sky' | 'emerald' | 'amber' | 'rose' | 'violet' | 'muted';

interface DocLinkInput {
  kind: 'rest' | 'soap';
  requestId: string;
}

interface LinkableRequest {
  kind: 'rest' | 'soap';
  requestId: string;
  name: string;
  method: string;
  url: string;
}

interface DocRow {
  id: string;
  title: string;
  body: string;
  tagsJson: string;
  fontSize: DocFontSize;
  textAlign: DocTextAlign;
  textColor: DocTextColor;
  isPinned: number;
  createdAt: string;
  updatedAt: string;
}

function parseTags(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  if (raw.length > MAX_TAGS) return null;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') return null;
    const tag = entry.trim();
    if (!tag || tag.length > MAX_TAG_LEN) return null;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

function parseStoredTags(tagsJson: string): string[] {
  try {
    const parsed: unknown = JSON.parse(tagsJson);
    if (Array.isArray(parsed)) return parsed.filter((t): t is string => typeof t === 'string');
  } catch {
    /* ignore corrupted tag json */
  }
  return [];
}

function parseLinks(raw: unknown): DocLinkInput[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_LINKS) return null;
  const seen = new Set<string>();
  const out: DocLinkInput[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) return null;
    const kind = item.kind;
    const requestId = item.requestId;
    if ((kind !== 'rest' && kind !== 'soap') || typeof requestId !== 'string' || !requestId.trim()) {
      return null;
    }
    const id = requestId.trim();
    const key = `${kind}:${id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ kind, requestId: id });
  }
  return out;
}

function validateOwnedLinks(userId: string, links: DocLinkInput[]): boolean {
  for (const link of links) {
    if (link.kind === 'rest') {
      const row = db
        .prepare(
          `SELECT r.id FROM saved_requests r
           JOIN workspaces w ON w.id = r.workspace_id
           WHERE r.id = ? AND w.owner_user_id = ?`,
        )
        .get(link.requestId, userId);
      if (!row) return false;
    } else {
      const row = db
        .prepare('SELECT id FROM soap_saved_requests WHERE id = ? AND owner_user_id = ?')
        .get(link.requestId, userId);
      if (!row) return false;
    }
  }
  return true;
}

function replaceDocLinks(docId: string, links: DocLinkInput[]): void {
  db.prepare('DELETE FROM doc_request_links WHERE doc_id = ?').run(docId);
  const insert = db.prepare(
    'INSERT OR IGNORE INTO doc_request_links (doc_id, request_kind, request_id) VALUES (?, ?, ?)',
  );
  for (const link of links) {
    insert.run(docId, link.kind, link.requestId);
  }
}

function loadLinkableRequests(userId: string): LinkableRequest[] {
  const rest = db
    .prepare(
      `SELECT r.id AS requestId, r.name, r.method, r.url
       FROM saved_requests r
       JOIN workspaces w ON w.id = r.workspace_id
       WHERE w.owner_user_id = ?
       ORDER BY r.name COLLATE NOCASE`,
    )
    .all(userId) as Array<{ requestId: string; name: string; method: string; url: string }>;
  const soap = db
    .prepare(
      `SELECT id AS requestId, name, method, url
       FROM soap_saved_requests
       WHERE owner_user_id = ?
       ORDER BY name COLLATE NOCASE`,
    )
    .all(userId) as Array<{ requestId: string; name: string; method: string; url: string }>;
  return [
    ...rest.map((r) => ({ kind: 'rest' as const, ...r })),
    ...soap.map((r) => ({ kind: 'soap' as const, ...r })),
  ];
}

function resolveDocLinks(docId: string, userId: string): LinkableRequest[] {
  const rows = db
    .prepare('SELECT request_kind AS kind, request_id AS requestId FROM doc_request_links WHERE doc_id = ?')
    .all(docId) as DocLinkInput[];
  if (rows.length === 0) return [];
  const all = loadLinkableRequests(userId);
  const byKey = new Map(all.map((r) => [`${r.kind}:${r.requestId}`, r]));
  const resolved: LinkableRequest[] = [];
  for (const row of rows) {
    const found = byKey.get(`${row.kind}:${row.requestId}`);
    if (found) resolved.push(found);
  }
  return resolved;
}

function formatDocRow(row: DocRow, links?: LinkableRequest[]) {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    tags: parseStoredTags(row.tagsJson),
    fontSize: row.fontSize,
    textAlign: row.textAlign,
    textColor: row.textColor,
    isPinned: row.isPinned === 1,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...(links !== undefined ? { links } : {}),
  };
}

export function registerDocsRoutes(api: Hono<{ Variables: { userId: string } }>): void {
  const guard = requireFeature('docs');
  api.use('/docs', guard);
  api.use('/docs/*', guard);

  api.get('/docs', (c) => {
    const uid = c.get('userId');
    const q = (c.req.query('q') ?? '').trim().toLowerCase();
    const tagFilter = (c.req.query('tag') ?? '').trim().toLowerCase();
    const sort = c.req.query('sort') === 'title' ? 'title' : 'updated';

    const orderSql =
      sort === 'title'
        ? 'ORDER BY is_pinned DESC, title COLLATE NOCASE ASC'
        : 'ORDER BY is_pinned DESC, updated_at DESC, rowid DESC';

    const rows = db
      .prepare(
        `SELECT id, title, body, tags_json AS tagsJson, font_size AS fontSize,
                text_align AS textAlign, text_color AS textColor, is_pinned AS isPinned,
                created_at AS createdAt, updated_at AS updatedAt
         FROM docs WHERE owner_user_id = ? ${orderSql}`,
      )
      .all(uid) as DocRow[];

    const items = rows
      .map((row) => {
        const tags = parseStoredTags(row.tagsJson);
        return {
          id: row.id,
          title: row.title,
          tags,
          fontSize: row.fontSize,
          textAlign: row.textAlign,
          textColor: row.textColor,
          isPinned: row.isPinned === 1,
          bodyLength: row.body.length,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
          _bodyLower: row.body.toLowerCase(),
        };
      })
      .filter((item) => {
        if (tagFilter && !item.tags.some((t) => t.toLowerCase() === tagFilter)) return false;
        if (q) {
          const hit =
            item.title.toLowerCase().includes(q) ||
            item._bodyLower.includes(q) ||
            item.tags.some((t) => t.toLowerCase().includes(q));
          if (!hit) return false;
        }
        return true;
      })
      .map(({ _bodyLower: _, ...rest }) => rest);

    return c.json({
      items,
      maxDocs: docsMaxPerUser(),
      linkableRequests: loadLinkableRequests(uid),
    });
  });

  api.get('/docs/:id', (c) => {
    const uid = c.get('userId');
    const row = db
      .prepare(
        `SELECT id, title, body, tags_json AS tagsJson, font_size AS fontSize,
                text_align AS textAlign, text_color AS textColor, is_pinned AS isPinned,
                created_at AS createdAt, updated_at AS updatedAt
         FROM docs WHERE id = ? AND owner_user_id = ?`,
      )
      .get(c.req.param('id'), uid) as DocRow | undefined;
    if (!row) return apiError(c, 'Document not found.', 404);
    return c.json(formatDocRow(row, resolveDocLinks(row.id, uid)));
  });

  api.post('/docs', bodyLimit({ maxSize: 128 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const body = await parseBody(c);
    if (!isPlainObject(body) || !isValidName(body.title, 120)) {
      return apiError(c, 'Document title must be 1–120 characters.');
    }
    const content = body.body === undefined ? '' : body.body;
    if (typeof content !== 'string' || content.length > MAX_BODY_CHARS) {
      return apiError(c, `Document body must be a string up to ${MAX_BODY_CHARS} characters.`);
    }
    const tags = body.tags === undefined ? [] : parseTags(body.tags);
    if (!tags) return apiError(c, `Tags must be an array of up to ${MAX_TAGS} items (1–${MAX_TAG_LEN} chars each).`);

    const fontSize = body.fontSize === undefined ? 'base' : body.fontSize;
    if (typeof fontSize !== 'string' || !FONT_SIZES.has(fontSize)) {
      return apiError(c, 'Invalid fontSize. Allowed: sm, base, lg, xl.');
    }
    const textAlign = body.textAlign === undefined ? 'left' : body.textAlign;
    if (typeof textAlign !== 'string' || !TEXT_ALIGNS.has(textAlign)) {
      return apiError(c, 'Invalid textAlign. Allowed: left, center, right, justify.');
    }
    const textColor = body.textColor === undefined ? 'default' : body.textColor;
    if (typeof textColor !== 'string' || !TEXT_COLORS.has(textColor)) {
      return apiError(c, 'Invalid textColor.');
    }
    const isPinned = body.isPinned === true ? 1 : 0;
    const links = body.links === undefined ? [] : parseLinks(body.links);
    if (!links) return apiError(c, `Links must be an array of up to ${MAX_LINKS} valid request references.`);
    if (!validateOwnedLinks(uid, links)) return apiError(c, 'One or more linked requests were not found.', 404);

    const maxDocs = docsMaxPerUser();
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const title = body.title.trim();

    const outcome = db.transaction(() => {
      const countRow = db
        .prepare('SELECT COUNT(*) AS count FROM docs WHERE owner_user_id = ?')
        .get(uid) as { count: number };
      if (countRow.count >= maxDocs) {
        return { ok: false as const, status: 409 as const, error: `Document limit reached (${maxDocs} max).` };
      }
      db.prepare(
        `INSERT INTO docs (id, owner_user_id, title, body, tags_json, font_size, text_align, text_color, is_pinned, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, uid, title, content, JSON.stringify(tags), fontSize, textAlign, textColor, isPinned, now, now);
      replaceDocLinks(id, links);
      writeAudit('doc.created', uid, uid, { docId: id, tagCount: tags.length, linkCount: links.length });
      return { ok: true as const };
    }).immediate();

    if (!outcome.ok) return apiError(c, outcome.error, outcome.status);
    return c.json(
      formatDocRow(
        {
          id,
          title,
          body: content,
          tagsJson: JSON.stringify(tags),
          fontSize: fontSize as DocFontSize,
          textAlign: textAlign as DocTextAlign,
          textColor: textColor as DocTextColor,
          isPinned,
          createdAt: now,
          updatedAt: now,
        },
        resolveDocLinks(id, uid),
      ),
      201,
    );
  });

  api.post('/docs/:id/duplicate', (c) => {
    const uid = c.get('userId');
    const sourceId = c.req.param('id');
    const maxDocs = docsMaxPerUser();
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    const outcome = db.transaction(() => {
      const source = db
        .prepare(
          `SELECT id, title, body, tags_json AS tagsJson, font_size AS fontSize,
                  text_align AS textAlign, text_color AS textColor, is_pinned AS isPinned,
                  created_at AS createdAt, updated_at AS updatedAt
           FROM docs WHERE id = ? AND owner_user_id = ?`,
        )
        .get(sourceId, uid) as DocRow | undefined;
      if (!source) return { ok: false as const, status: 404 as const, error: 'Document not found.' };

      const countRow = db
        .prepare('SELECT COUNT(*) AS count FROM docs WHERE owner_user_id = ?')
        .get(uid) as { count: number };
      if (countRow.count >= maxDocs) {
        return { ok: false as const, status: 409 as const, error: `Document limit reached (${maxDocs} max).` };
      }

      const suffix = ' (copy)';
      const nextTitle =
        source.title.length + suffix.length <= 120
          ? `${source.title}${suffix}`
          : `${source.title.slice(0, 120 - suffix.length)}${suffix}`;

      db.prepare(
        `INSERT INTO docs (id, owner_user_id, title, body, tags_json, font_size, text_align, text_color, is_pinned, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      ).run(id, uid, nextTitle, source.body, source.tagsJson, source.fontSize, source.textAlign, source.textColor, now, now);

      const sourceLinks = db
        .prepare('SELECT request_kind AS kind, request_id AS requestId FROM doc_request_links WHERE doc_id = ?')
        .all(sourceId) as DocLinkInput[];
      replaceDocLinks(id, sourceLinks);
      writeAudit('doc.created', uid, uid, { docId: id, duplicatedFrom: sourceId });
      return {
        ok: true as const,
        row: {
          ...source,
          id,
          title: nextTitle,
          isPinned: 0,
          createdAt: now,
          updatedAt: now,
        },
      };
    }).immediate();

    if (!outcome.ok) return apiError(c, outcome.error, outcome.status);
    return c.json(formatDocRow(outcome.row, resolveDocLinks(id, uid)), 201);
  });

  api.patch('/docs/:id', bodyLimit({ maxSize: 128 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const id = c.req.param('id');
    const existing = db
      .prepare(
        `SELECT id, title, body, tags_json AS tagsJson, font_size AS fontSize,
                text_align AS textAlign, text_color AS textColor, is_pinned AS isPinned,
                created_at AS createdAt, updated_at AS updatedAt
         FROM docs WHERE id = ? AND owner_user_id = ?`,
      )
      .get(id, uid) as DocRow | undefined;
    if (!existing) return apiError(c, 'Document not found.', 404);

    const body = await parseBody(c);
    if (!isPlainObject(body)) return apiError(c, 'Invalid update payload.');

    let nextTitle = existing.title;
    let nextBody = existing.body;
    let nextTagsJson = existing.tagsJson;
    let nextFontSize: DocFontSize = existing.fontSize;
    let nextTextAlign: DocTextAlign = existing.textAlign;
    let nextTextColor: DocTextColor = existing.textColor;
    let nextPinned = existing.isPinned;
    let nextLinks: DocLinkInput[] | undefined;

    if (body.title !== undefined) {
      if (!isValidName(body.title, 120)) return apiError(c, 'Document title must be 1–120 characters.');
      nextTitle = body.title.trim();
    }
    if (body.body !== undefined) {
      if (typeof body.body !== 'string' || body.body.length > MAX_BODY_CHARS) {
        return apiError(c, `Document body must be a string up to ${MAX_BODY_CHARS} characters.`);
      }
      nextBody = body.body;
    }
    if (body.tags !== undefined) {
      const tags = parseTags(body.tags);
      if (!tags) return apiError(c, `Tags must be an array of up to ${MAX_TAGS} items (1–${MAX_TAG_LEN} chars each).`);
      nextTagsJson = JSON.stringify(tags);
    }
    if (body.fontSize !== undefined) {
      if (typeof body.fontSize !== 'string' || !FONT_SIZES.has(body.fontSize)) {
        return apiError(c, 'Invalid fontSize. Allowed: sm, base, lg, xl.');
      }
      nextFontSize = body.fontSize as DocFontSize;
    }
    if (body.textAlign !== undefined) {
      if (typeof body.textAlign !== 'string' || !TEXT_ALIGNS.has(body.textAlign)) {
        return apiError(c, 'Invalid textAlign. Allowed: left, center, right, justify.');
      }
      nextTextAlign = body.textAlign as DocTextAlign;
    }
    if (body.textColor !== undefined) {
      if (typeof body.textColor !== 'string' || !TEXT_COLORS.has(body.textColor)) {
        return apiError(c, 'Invalid textColor.');
      }
      nextTextColor = body.textColor as DocTextColor;
    }
    if (body.isPinned !== undefined) {
      if (typeof body.isPinned !== 'boolean') return apiError(c, 'isPinned must be a boolean.');
      nextPinned = body.isPinned ? 1 : 0;
    }
    if (body.links !== undefined) {
      const parsed = parseLinks(body.links);
      if (!parsed) return apiError(c, `Links must be an array of up to ${MAX_LINKS} valid request references.`);
      if (!validateOwnedLinks(uid, parsed)) return apiError(c, 'One or more linked requests were not found.', 404);
      nextLinks = parsed;
    }

    const now = new Date().toISOString();
    db.transaction(() => {
      db.prepare(
        `UPDATE docs SET title = ?, body = ?, tags_json = ?, font_size = ?, text_align = ?,
                         text_color = ?, is_pinned = ?, updated_at = ?
         WHERE id = ? AND owner_user_id = ?`,
      ).run(nextTitle, nextBody, nextTagsJson, nextFontSize, nextTextAlign, nextTextColor, nextPinned, now, id, uid);
      if (nextLinks !== undefined) replaceDocLinks(id, nextLinks);
      writeAudit('doc.updated', uid, uid, {
        docId: id,
        bodyLength: nextBody.length,
        ...(nextLinks !== undefined ? { linkCount: nextLinks.length } : {}),
      });
    }).immediate();

    return c.json(
      formatDocRow(
        {
          id,
          title: nextTitle,
          body: nextBody,
          tagsJson: nextTagsJson,
          fontSize: nextFontSize,
          textAlign: nextTextAlign,
          textColor: nextTextColor,
          isPinned: nextPinned,
          createdAt: existing.createdAt,
          updatedAt: now,
        },
        resolveDocLinks(id, uid),
      ),
    );
  });

  api.delete('/docs/:id', (c) => {
    const uid = c.get('userId');
    const id = c.req.param('id');
    const res = db.prepare('DELETE FROM docs WHERE id = ? AND owner_user_id = ?').run(id, uid);
    if (!res.changes) return apiError(c, 'Document not found.', 404);
    writeAudit('doc.deleted', uid, uid, { docId: id });
    return c.json({ ok: true });
  });
}
