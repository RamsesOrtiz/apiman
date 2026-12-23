import dns from 'node:dns/promises';
import net from 'node:net';
import type { LookupAddress } from 'node:dns';
import type { ProxyAuthConfig } from './types.js';

const HEADER_NAME_REGEX = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const CONTROL_CHAR_REGEX = /[\r\n\0]/;

const HOP_BY_HOP_HEADERS = new Set([
  'host',
  'connection',
  'content-length',
  'transfer-encoding',
  'keep-alive',
  'upgrade',
  'proxy-connection',
  'te',
  'trailer',
]);

/**
 * Canonical list of credential-bearing header names. Used to strip secrets on
 * cross-origin redirects and to redact history exports.
 */
export const SENSITIVE_HEADER_NAMES: ReadonlySet<string> = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
]);

export function isSensitiveHeader(name: string): boolean {
  return SENSITIVE_HEADER_NAMES.has(name.trim().toLowerCase());
}

const METADATA_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'metadata.goog',
  '100.100.100.200',
  'fd00:ec2::254',
]);

function stripBrackets(hostname: string): string {
  return hostname.startsWith('[') && hostname.endsWith(']')
    ? hostname.slice(1, -1)
    : hostname;
}

/**
 * Extracts a dotted-quad IPv4 address from an IPv4-mapped IPv6 address
 * (supporting both `::ffff:1.2.3.4` and URL-canonicalized `::ffff:0102:0304`).
 */
export function extractMappedIpv4(ip: string): string | null {
  const lower = stripBrackets(ip).toLowerCase();
  if (!lower.startsWith('::ffff:')) {
    return null;
  }

  const suffix = lower.slice('::ffff:'.length);
  if (net.isIPv4(suffix)) {
    return suffix;
  }

  const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(suffix);
  if (!hexMatch) {
    return null;
  }

  const hi = Number.parseInt(hexMatch[1], 16);
  const lo = Number.parseInt(hexMatch[2], 16);
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

/**
 * Checks whether an IPv4 address belongs to loopback, link-local, or private ranges.
 */
export function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

/**
 * Checks whether an IPv6 address (or IPv4-mapped IPv6) is loopback, link-local (`fe80::/10`), or ULA.
 */
export function isPrivateIpv6(ip: string): boolean {
  const normalized = stripBrackets(ip).toLowerCase();
  if (normalized === '::' || normalized === '::1') return true;

  const mappedV4 = extractMappedIpv4(normalized);
  if (mappedV4) {
    return isPrivateIpv4(mappedV4);
  }

  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;

  const firstHextet = normalized.split(':')[0];
  if (firstHextet) {
    const val = Number.parseInt(firstHextet, 16);
    if (!Number.isNaN(val) && (val & 0xffc0) === 0xfe80) {
      return true;
    }
  }

  return false;
}

/**
 * Checks a single IP address against cloud metadata blocks and private-network rules.
 */
function validateIpAddress(
  ip: string,
  allowPrivateNetwork: boolean,
): { ok: true } | { ok: false; reason: string } {
  const cleanIp = stripBrackets(ip).toLowerCase();
  const mappedV4 = extractMappedIpv4(cleanIp);
  const effectiveIp = mappedV4 ?? cleanIp;

  if (METADATA_HOSTS.has(cleanIp) || METADATA_HOSTS.has(effectiveIp)) {
    return { ok: false, reason: 'Requests to cloud metadata endpoints are blocked.' };
  }

  const isPrivate = net.isIPv4(effectiveIp)
    ? isPrivateIpv4(effectiveIp)
    : net.isIPv6(cleanIp)
      ? isPrivateIpv6(cleanIp)
      : false;

  if (isPrivate && !allowPrivateNetwork) {
    return {
      ok: false,
      reason:
        'Requests to localhost or private network addresses require allowPrivateNetwork: true.',
    };
  }

  return { ok: true };
}

/**
 * Validates a target URL syntactically against protocol allowlists,
 * cloud metadata blocks, and literal private-network IPs/hostnames.
 */
export function validateTargetUrl(
  rawUrl: string,
  allowPrivateNetwork: boolean,
): { ok: true; url: URL } | { ok: false; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: 'Invalid URL format.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'Only http:// and https:// URLs are allowed.' };
  }

  const host = stripBrackets(parsed.hostname.toLowerCase());
  if (!host) {
    return { ok: false, reason: 'Target URL must include a valid hostname.' };
  }

  if (METADATA_HOSTS.has(host)) {
    return { ok: false, reason: 'Requests to cloud metadata endpoints are blocked.' };
  }

  const isLocalHostname =
    host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local');
  if (isLocalHostname && !allowPrivateNetwork) {
    return {
      ok: false,
      reason:
        'Requests to localhost or private network addresses require allowPrivateNetwork: true.',
    };
  }

  if (net.isIP(host) !== 0) {
    const ipCheck = validateIpAddress(host, allowPrivateNetwork);
    if (!ipCheck.ok) {
      return ipCheck;
    }
  }

  return { ok: true, url: parsed };
}

/**
 * Validates a target URL and resolves DNS records up front, verifying every
 * resolved IP to prevent DNS-rebinding and hostname-based SSRF bypasses.
 */
export async function resolveAndValidateTargetUrl(
  rawUrl: string,
  allowPrivateNetwork: boolean,
): Promise<
  | { ok: true; url: URL; addresses: LookupAddress[] }
  | { ok: false; reason: string }
> {
  const initial = validateTargetUrl(rawUrl, allowPrivateNetwork);
  if (!initial.ok) {
    return initial;
  }

  const host = stripBrackets(initial.url.hostname.toLowerCase());
  const ipVersion = net.isIP(host);
  if (ipVersion !== 0) {
    return {
      ok: true,
      url: initial.url,
      addresses: [{ address: host, family: ipVersion }],
    };
  }

  let resolved: LookupAddress[];
  try {
    resolved = await dns.lookup(host, { all: true });
  } catch {
    return { ok: false, reason: 'Failed to resolve target hostname.' };
  }

  if (resolved.length === 0) {
    return { ok: false, reason: 'Target hostname did not resolve to any IP address.' };
  }

  for (const entry of resolved) {
    const check = validateIpAddress(entry.address, allowPrivateNetwork);
    if (!check.ok) {
      return check;
    }
  }

  return { ok: true, url: initial.url, addresses: resolved };
}

/**
 * Validates and sanitizes outgoing request headers, blocking CRLF injection
 * and stripping hop-by-hop headers.
 */
export function sanitizeHeaders(
  rawHeaders: Record<string, string> | undefined,
): { ok: true; headers: Record<string, string> } | { ok: false; reason: string } {
  const sanitized: Record<string, string> = {};
  if (!rawHeaders) {
    return { ok: true, headers: sanitized };
  }

  for (const [rawKey, rawValue] of Object.entries(rawHeaders)) {
    const key = rawKey.trim();
    if (!key) continue;

    if (CONTROL_CHAR_REGEX.test(key) || CONTROL_CHAR_REGEX.test(rawValue)) {
      return { ok: false, reason: `Invalid control characters in header "${key}".` };
    }

    if (!HEADER_NAME_REGEX.test(key)) {
      return { ok: false, reason: `Invalid header name "${key}".` };
    }

    if (HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
      continue;
    }

    sanitized[key] = rawValue;
  }

  return { ok: true, headers: sanitized };
}

/**
 * Applies structured authentication credentials onto sanitized request headers.
 * On success, `headerName` is the header that now carries the credential.
 */
export function applyAuthHeader(
  headers: Record<string, string>,
  auth: ProxyAuthConfig | undefined,
): { ok: true; headerName?: string } | { ok: false; reason: string } {
  if (!auth || auth.type === 'none') {
    return { ok: true };
  }

  if (auth.type === 'bearer') {
    if (CONTROL_CHAR_REGEX.test(auth.token)) {
      return { ok: false, reason: 'Bearer token contains invalid control characters.' };
    }
    headers['Authorization'] = `Bearer ${auth.token}`;
    return { ok: true, headerName: 'Authorization' };
  }

  if (auth.type === 'basic') {
    if (CONTROL_CHAR_REGEX.test(auth.username) || CONTROL_CHAR_REGEX.test(auth.password)) {
      return { ok: false, reason: 'Basic auth credentials contain invalid control characters.' };
    }
    const encoded = Buffer.from(`${auth.username}:${auth.password}`, 'utf8').toString('base64');
    headers['Authorization'] = `Basic ${encoded}`;
    return { ok: true, headerName: 'Authorization' };
  }

  if (auth.type === 'api-key') {
    const headerName = auth.headerName.trim();
    if (!headerName || !HEADER_NAME_REGEX.test(headerName)) {
      return { ok: false, reason: 'Invalid API key header name.' };
    }
    if (CONTROL_CHAR_REGEX.test(auth.value)) {
      return { ok: false, reason: 'API key value contains invalid control characters.' };
    }
    if (HOP_BY_HOP_HEADERS.has(headerName.toLowerCase())) {
      return { ok: false, reason: `Header "${headerName}" is not permitted.` };
    }
    headers[headerName] = auth.value;
    return { ok: true, headerName };
  }

  return { ok: false, reason: 'Unsupported authentication type.' };
}
