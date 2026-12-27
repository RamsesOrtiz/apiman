import { db } from './db.js';

export type AssertionTarget = 'status' | 'timeMs' | 'header' | 'bodyContains' | 'jsonPath';
export type AssertionOperator =
  | 'eq'
  | 'neq'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'contains'
  | 'notContains'
  | 'exists';

export interface AssertionRule {
  id: string;
  target: AssertionTarget;
  property: string | null;
  operator: AssertionOperator;
  expected: string | null;
  enabled: boolean;
  sortOrder: number;
}

export interface AssertionResult {
  id: string;
  target: AssertionTarget;
  property: string | null;
  operator: AssertionOperator;
  expected: string | null;
  passed: boolean;
  actual: string | null;
  message: string;
}

export interface EvaluableResponse {
  status: number;
  timeMs: number;
  headers: Record<string, string>;
  body: string;
}

export const ASSERTION_TARGETS = new Set<AssertionTarget>(['status', 'timeMs', 'header', 'bodyContains', 'jsonPath']);
export const ASSERTION_OPERATORS = new Set<AssertionOperator>([
  'eq',
  'neq',
  'gt',
  'gte',
  'lt',
  'lte',
  'contains',
  'notContains',
  'exists',
]);
export const MAX_ASSERTIONS_PER_REQUEST = 20;
const FORBIDDEN_PATH_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_JSON_PATH_DEPTH = 12;

/**
 * Safely reads a bounded dot/bracket path (e.g. `$.data.items[0].id` or `ok`) from parsed JSON.
 * Strictly zero-eval and blocks prototype-pollution keys.
 */
export function readJsonPath(root: unknown, rawPath: string): { found: boolean; value: unknown } {
  let cleaned = rawPath.trim();
  if (cleaned.startsWith('$.')) cleaned = cleaned.slice(2);
  else if (cleaned.startsWith('$')) cleaned = cleaned.slice(1);
  if (!cleaned) return { found: true, value: root };

  const tokens: Array<string | number> = [];
  const tokenPattern = /([^[.\]]+)|\[(\d+)\]/g;
  let match: RegExpExecArray | null;
  while ((match = tokenPattern.exec(cleaned)) !== null) {
    if (tokens.length >= MAX_JSON_PATH_DEPTH) return { found: false, value: undefined };
    if (match[1] !== undefined) {
      const key = match[1].trim();
      if (!key || FORBIDDEN_PATH_KEYS.has(key)) return { found: false, value: undefined };
      tokens.push(key);
    } else if (match[2] !== undefined) {
      tokens.push(Number(match[2]));
    }
  }

  let current: unknown = root;
  for (const token of tokens) {
    if (current === null || current === undefined) return { found: false, value: undefined };
    if (typeof token === 'number') {
      if (!Array.isArray(current) || token < 0 || token >= current.length) {
        return { found: false, value: undefined };
      }
      current = current[token];
    } else {
      if (typeof current !== 'object' || Array.isArray(current)) {
        return { found: false, value: undefined };
      }
      if (!Object.prototype.hasOwnProperty.call(current, token)) {
        return { found: false, value: undefined };
      }
      current = (current as Record<string, unknown>)[token];
    }
  }
  return { found: true, value: current };
}

function getHeaderCaseInsensitive(headers: Record<string, string>, name: string): string | undefined {
  const needle = name.trim().toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.trim().toLowerCase() === needle) return v;
  }
  return undefined;
}

function stringifyActual(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

function compareValues(operator: AssertionOperator, found: boolean, rawActual: unknown, expected: string | null): boolean {
  if (operator === 'exists') return found && rawActual !== undefined && rawActual !== null;
  if (!found || rawActual === undefined) return false;

  const actualStr = stringifyActual(rawActual);
  const expectedStr = expected ?? '';

  if (operator === 'eq') return actualStr === expectedStr;
  if (operator === 'neq') return actualStr !== expectedStr;
  if (operator === 'contains') return actualStr.toLowerCase().includes(expectedStr.toLowerCase());
  if (operator === 'notContains') return !actualStr.toLowerCase().includes(expectedStr.toLowerCase());

  const actualNum = Number(rawActual);
  const expectedNum = Number(expectedStr);
  if (!Number.isFinite(actualNum) || !Number.isFinite(expectedNum)) return false;

  if (operator === 'gt') return actualNum > expectedNum;
  if (operator === 'gte') return actualNum >= expectedNum;
  if (operator === 'lt') return actualNum < expectedNum;
  if (operator === 'lte') return actualNum <= expectedNum;
  return false;
}

export function evaluateAssertions(rules: readonly AssertionRule[], response: EvaluableResponse): AssertionResult[] {
  const active = rules.filter((r) => r.enabled);
  if (active.length === 0) return [];

  let parsedJson: unknown = undefined;
  let jsonParsed = false;

  return active.map((rule) => {
    let found = true;
    let rawActual: unknown;
    let label: string = rule.target;

    if (rule.target === 'status') {
      rawActual = response.status;
      label = 'status';
    } else if (rule.target === 'timeMs') {
      rawActual = response.timeMs;
      label = 'timeMs';
    } else if (rule.target === 'header') {
      const prop = rule.property?.trim() ?? '';
      label = `header[${prop}]`;
      const headerVal = prop ? getHeaderCaseInsensitive(response.headers, prop) : undefined;
      found = headerVal !== undefined;
      rawActual = headerVal;
    } else if (rule.target === 'bodyContains') {
      rawActual = response.body;
      label = 'body';
    } else {
      const path = rule.property?.trim() ?? '';
      label = `jsonPath[${path}]`;
      if (!jsonParsed) {
        jsonParsed = true;
        try {
          parsedJson = JSON.parse(response.body);
        } catch {
          parsedJson = undefined;
        }
      }
      if (parsedJson === undefined) {
        found = false;
        rawActual = undefined;
      } else {
        const res = readJsonPath(parsedJson, path);
        found = res.found;
        rawActual = res.value;
      }
    }

    const passed = compareValues(rule.operator, found, rawActual, rule.expected);
    const actualStr = found ? stringifyActual(rawActual) : null;
    const message = passed
      ? `PASS: ${label} ${rule.operator}${rule.operator === 'exists' ? '' : ` ${rule.expected ?? ''}`}`
      : `FAIL: ${label} ${rule.operator}${rule.operator === 'exists' ? '' : ` ${rule.expected ?? ''}`} (actual: ${actualStr ?? 'missing'})`;

    return {
      id: rule.id,
      target: rule.target,
      property: rule.property,
      operator: rule.operator,
      expected: rule.expected,
      passed,
      actual: actualStr !== null && actualStr.length > 200 ? `${actualStr.slice(0, 200)}…` : actualStr,
      message,
    };
  });
}

export function loadAssertionsForRequest(requestId: string): AssertionRule[] {
  const rows = db
    .prepare(
      `SELECT id, target, property, operator, expected, enabled, sort_order AS sortOrder
       FROM request_assertions
       WHERE request_id = ?
       ORDER BY sort_order ASC, created_at ASC`,
    )
    .all(requestId) as Array<{
    id: string;
    target: AssertionTarget;
    property: string | null;
    operator: AssertionOperator;
    expected: string | null;
    enabled: number;
    sortOrder: number;
  }>;
  return rows.map((row) => ({
    id: row.id,
    target: row.target,
    property: row.property,
    operator: row.operator,
    expected: row.expected,
    enabled: row.enabled === 1,
    sortOrder: row.sortOrder,
  }));
}
