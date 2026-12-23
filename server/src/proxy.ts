import type { LookupAddress } from 'node:dns';
import { Agent, fetch as undiciFetch, type Response as UndiciResponse } from 'undici';
import {
  SENSITIVE_HEADER_NAMES,
  applyAuthHeader,
  resolveAndValidateTargetUrl,
  sanitizeHeaders,
} from './security.js';
import {
  ALLOWED_METHODS,
  type ExecuteRequest,
  type ExecuteResponse,
  type HttpMethod,
} from './types.js';

export const MAX_REQUEST_BODY_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_RESPONSE_BODY_BYTES = 5 * 1024 * 1024; // 5 MB
const UPSTREAM_TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 5;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const BODY_DESCRIBING_HEADERS = new Set(['content-type', 'content-encoding', 'content-language', 'content-location']);

export class ProxyValidationError extends Error {
  readonly statusCode: 400 | 403;

  constructor(message: string, statusCode: 400 | 403 = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export class ProxyUpstreamError extends Error {
  readonly statusCode: 502 | 504;

  constructor(message: string, statusCode: 502 | 504 = 502) {
    super(message);
    this.statusCode = statusCode;
  }
}

export class ProxyAbortedError extends Error {
  constructor(message = 'Request cancelled by client.') {
    super(message);
    this.name = 'ProxyAbortedError';
  }
}

function isAllowedMethod(value: string): value is HttpMethod {
  return (ALLOWED_METHODS as readonly string[]).includes(value);
}

/**
 * Creates a one-shot undici Agent pinned to pre-validated DNS addresses
 * to prevent DNS-rebinding TOCTOU attacks.
 */
function createPinnedAgent(addresses: LookupAddress[]): Agent {
  return new Agent({
    connect: {
      lookup: (_hostname, options, callback) => {
        if (options && typeof options === 'object' && 'all' in options && options.all) {
          callback(null, addresses);
          return;
        }
        const first = addresses[0];
        callback(null, first.address, first.family);
      },
    },
  });
}

/**
 * Reads a Response body up to `maxBytes` to prevent memory exhaustion.
 */
async function readBoundedBody(response: UndiciResponse, maxBytes: number): Promise<string> {
  if (!response.body) {
    return '';
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;

    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel();
      throw new ProxyUpstreamError(
        `Upstream response exceeded the ${Math.round(maxBytes / (1024 * 1024))} MB limit.`,
      );
    }
    chunks.push(value);
  }

  return Buffer.concat(chunks, totalBytes).toString('utf8');
}

function responseHeadersToRecord(headers: UndiciResponse['headers']): Record<string, string> {
  const result: Record<string, string> = {};
  headers.forEach((value, key) => {
    result[key] = value;
  });
  return result;
}

function isSsrfRejection(reason: string): boolean {
  return (
    reason.includes('blocked') ||
    reason.includes('allowPrivateNetwork')
  );
}

/**
 * Executes an outbound HTTP request from the local proxy with SSRF protection,
 * DNS-pinned connections, header sanitization, timeout enforcement, and timing measurement.
 */
export async function executeProxyRequest(
  payload: ExecuteRequest,
  clientSignal?: AbortSignal,
): Promise<ExecuteResponse> {
  const normalizedMethod =
    typeof payload.method === 'string' ? payload.method.trim().toUpperCase() : '';
  if (!isAllowedMethod(normalizedMethod)) {
    throw new ProxyValidationError(
      `Unsupported HTTP method. Allowed: ${ALLOWED_METHODS.join(', ')}.`,
      400,
    );
  }

  if (typeof payload.url !== 'string' || !payload.url.trim()) {
    throw new ProxyValidationError('Target URL is required.', 400);
  }

  const allowPrivate = payload.allowPrivateNetwork === true;
  const initialResolution = await resolveAndValidateTargetUrl(
    payload.url.trim(),
    allowPrivate,
  );
  if (!initialResolution.ok) {
    throw new ProxyValidationError(
      initialResolution.reason,
      isSsrfRejection(initialResolution.reason) ? 403 : 400,
    );
  }

  const headerCheck = sanitizeHeaders(payload.headers);
  if (!headerCheck.ok) {
    throw new ProxyValidationError(headerCheck.reason, 400);
  }

  const headers = { ...headerCheck.headers };
  const authCheck = applyAuthHeader(headers, payload.auth);
  if (!authCheck.ok) {
    throw new ProxyValidationError(authCheck.reason, 400);
  }

  // Credential headers (including a custom API-key header) must never follow a cross-origin redirect.
  const crossOriginStrippedHeaders = new Set(SENSITIVE_HEADER_NAMES);
  if (authCheck.headerName) crossOriginStrippedHeaders.add(authCheck.headerName.toLowerCase());

  const canSendBody = normalizedMethod !== 'GET' && normalizedMethod !== 'HEAD';
  const body = canSendBody && typeof payload.body === 'string' ? payload.body : undefined;
  if (body !== undefined && Buffer.byteLength(body, 'utf8') > MAX_REQUEST_BODY_BYTES) {
    throw new ProxyValidationError('Request body exceeds the 2 MB limit.', 400);
  }

  const start = performance.now();

  let currentUrl = initialResolution.url;
  let currentAddresses = initialResolution.addresses;
  let currentMethod: HttpMethod = normalizedMethod;
  let currentBody = body;
  const currentHeaders = { ...headers };
  let response: UndiciResponse;

  let currentAgent: Agent | null = null;

  try {
    for (let redirectCount = 0; ; redirectCount++) {
      if (currentAgent) {
        await currentAgent.close();
        currentAgent = null;
      }
      currentAgent = createPinnedAgent(currentAddresses);
      const timeoutSignal = AbortSignal.timeout(UPSTREAM_TIMEOUT_MS);
      const signal = clientSignal ? AbortSignal.any([timeoutSignal, clientSignal]) : timeoutSignal;
      response = await undiciFetch(currentUrl, {
        method: currentMethod,
        headers: currentHeaders,
        body: currentBody,
        redirect: 'manual',
        dispatcher: currentAgent,
        signal,
      });

      if (!REDIRECT_STATUSES.has(response.status)) {
        break;
      }

      const location = response.headers.get('location');
      if (!location) {
        break;
      }

      await response.body?.cancel();

      if (redirectCount >= MAX_REDIRECTS) {
        throw new ProxyUpstreamError('Upstream server exceeded maximum redirect limit.');
      }

      let nextUrlResolved: string;
      try {
        nextUrlResolved = new URL(location, currentUrl).toString();
      } catch {
        throw new ProxyUpstreamError('Upstream redirect has an invalid Location header.');
      }
      const nextResolution = await resolveAndValidateTargetUrl(
        nextUrlResolved,
        allowPrivate,
      );
      if (!nextResolution.ok) {
        throw new ProxyValidationError(
          `Redirect blocked: ${nextResolution.reason}`,
          403,
        );
      }

      // Strip credential headers when redirecting to a different origin.
      if (nextResolution.url.origin !== currentUrl.origin) {
        for (const headerKey of Object.keys(currentHeaders)) {
          if (crossOriginStrippedHeaders.has(headerKey.toLowerCase())) {
            delete currentHeaders[headerKey];
          }
        }
      }

      if (
        response.status === 303 ||
        ((response.status === 301 || response.status === 302) && currentMethod === 'POST')
      ) {
        currentMethod = 'GET';
        currentBody = undefined;
        for (const headerKey of Object.keys(currentHeaders)) {
          if (BODY_DESCRIBING_HEADERS.has(headerKey.toLowerCase())) {
            delete currentHeaders[headerKey];
          }
        }
      }

      currentUrl = nextResolution.url;
      currentAddresses = nextResolution.addresses;
    }

    const bodyText = await readBoundedBody(response, MAX_RESPONSE_BODY_BYTES);
    const timeMs = Math.round(performance.now() - start);
    const sizeBytes = Buffer.byteLength(bodyText, 'utf8');

    return {
      status: response.status,
      statusText: response.statusText,
      timeMs,
      sizeBytes,
      headers: responseHeadersToRecord(response.headers),
      body: bodyText,
    };
  } catch (err) {
    if (err instanceof ProxyValidationError || err instanceof ProxyUpstreamError || err instanceof ProxyAbortedError) {
      throw err;
    }
    if (clientSignal?.aborted) {
      throw new ProxyAbortedError();
    }
    if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new ProxyUpstreamError('Upstream request timed out.', 504);
    }
    throw new ProxyUpstreamError('Failed to reach upstream target.', 502);
  } finally {
    if (currentAgent) {
      await currentAgent.close();
    }
  }
}
