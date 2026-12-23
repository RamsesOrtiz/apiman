export type JwtTimingStatus = 'valid' | 'expired' | 'not-yet-valid' | 'none';

export interface DecodedJwtClaims {
  exp?: { raw: number; formatted: string };
  iat?: { raw: number; formatted: string };
  nbf?: { raw: number; formatted: string };
  timingStatus: JwtTimingStatus;
  timingLabel: string;
}

export type JwtDecodeResult =
  | {
      ok: true;
      tokenFormat: 'jwt' | 'payload-signature';
      header: Record<string, unknown> | null;
      payload: Record<string, unknown>;
      signature: string;
      headerJson: string;
      payloadJson: string;
      claims: DecodedJwtClaims;
    }
  | {
      ok: false;
      error: string;
    };

function decodeBase64Url(segment: string): string {
  if (!/^[A-Za-z0-9_-]*$/.test(segment)) {
    throw new Error('Segment contains invalid Base64URL characters.');
  }
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLength = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLength);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

function parseJsonObject(raw: string, label: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${label} must be a JSON object.`);
  }
  return parsed as Record<string, unknown>;
}

function formatEpochSeconds(seconds: number): string {
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) return String(seconds);
  return `${date.toLocaleString()} (${date.toISOString()})`;
}

function readClaims(payload: Record<string, unknown>, nowSeconds = Math.floor(Date.now() / 1000)): DecodedJwtClaims {
  const exp = typeof payload.exp === 'number' && Number.isFinite(payload.exp) ? payload.exp : undefined;
  const iat = typeof payload.iat === 'number' && Number.isFinite(payload.iat) ? payload.iat : undefined;
  const nbf = typeof payload.nbf === 'number' && Number.isFinite(payload.nbf) ? payload.nbf : undefined;

  let timingStatus: JwtTimingStatus = 'none';
  let timingLabel = 'No expiration claim';

  if (exp !== undefined && nowSeconds >= exp) {
    timingStatus = 'expired';
    timingLabel = `Expired (${new Date(exp * 1000).toLocaleString()})`;
  } else if (nbf !== undefined && nowSeconds < nbf) {
    timingStatus = 'not-yet-valid';
    timingLabel = `Not valid before ${new Date(nbf * 1000).toLocaleString()}`;
  } else if (exp !== undefined) {
    timingStatus = 'valid';
    timingLabel = `Valid until ${new Date(exp * 1000).toLocaleString()}`;
  }

  return {
    ...(exp !== undefined ? { exp: { raw: exp, formatted: formatEpochSeconds(exp) } } : {}),
    ...(iat !== undefined ? { iat: { raw: iat, formatted: formatEpochSeconds(iat) } } : {}),
    ...(nbf !== undefined ? { nbf: { raw: nbf, formatted: formatEpochSeconds(nbf) } } : {}),
    timingStatus,
    timingLabel,
  };
}

export function decodeJwt(input: string): JwtDecodeResult {
  const cleaned = input.trim().replace(/^Bearer\s+/i, '').trim();
  if (!cleaned) {
    return { ok: false, error: 'Paste a JWT token to decode its header and payload.' };
  }

  const parts = cleaned.split('.');
  if (parts.length === 2 && parts[0] && parts[1]) {
    try {
      const payload = parseJsonObject(decodeBase64Url(parts[0]), 'Token payload');
      return {
        ok: true,
        tokenFormat: 'payload-signature',
        header: null,
        payload,
        signature: parts[1],
        headerJson: '',
        payloadJson: JSON.stringify(payload, null, 2),
        claims: readClaims(payload),
      };
    } catch (cause) {
      return {
        ok: false,
        error: cause instanceof Error ? `Could not decode token: ${cause.message}` : 'Could not decode token.',
      };
    }
  }

  if (parts.length !== 3 || !parts[0] || !parts[1]) {
    return {
      ok: false,
      error: 'Invalid token format. Expected a 3-segment JWT (header.payload.signature) or a 2-segment signed token (payload.signature).',
    };
  }

  try {
    const header = parseJsonObject(decodeBase64Url(parts[0]), 'JWT header');
    const payload = parseJsonObject(decodeBase64Url(parts[1]), 'JWT payload');
    return {
      ok: true,
      tokenFormat: 'jwt',
      header,
      payload,
      signature: parts[2] ?? '',
      headerJson: JSON.stringify(header, null, 2),
      payloadJson: JSON.stringify(payload, null, 2),
      claims: readClaims(payload),
    };
  } catch (cause) {
    return {
      ok: false,
      error: cause instanceof Error ? `Could not decode JWT: ${cause.message}` : 'Could not decode JWT.',
    };
  }
}
