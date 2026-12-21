export const ALLOWED_METHODS = [
  'GET',
  'POST',
  'PUT',
  'DELETE',
  'PATCH',
  'HEAD',
  'OPTIONS',
] as const;

export type HttpMethod = (typeof ALLOWED_METHODS)[number];

export type ProxyAuthConfig =
  | { type: 'none' }
  | { type: 'bearer'; token: string }
  | { type: 'basic'; username: string; password: string }
  | { type: 'api-key'; headerName: string; value: string };

export interface ExecuteRequest {
  method: HttpMethod;
  url: string;
  headers?: Record<string, string>;
  body?: string;
  auth?: ProxyAuthConfig;
  allowPrivateNetwork?: boolean;
  requestHeaders?: Array<{ key: string; value: string; enabled: boolean }>;
}

export interface ExecuteResponse {
  status: number;
  statusText: string;
  timeMs: number;
  sizeBytes: number;
  headers: Record<string, string>;
  body: string;
  historyId?: string;
}

export interface ProxyErrorResponse {
  error: string;
}

export interface TokenRequest {
  username: string;
  password: string;
}

export interface TokenResponse {
  token: string;
  tokenType: 'Bearer';
  expiresIn: number;
}
