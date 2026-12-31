export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';
export type RequestTab = 'Params' | 'Auth' | 'Headers' | 'Body';
export type ResponseTab = 'Body' | 'Headers';
export type WorkView = 'Request' | 'Response';
export type PageView = 'workbench' | 'compare' | 'webtoken' | 'runner' | 'mocks' | 'loadtest' | 'monitors' | 'soap' | 'docs';
export type FeatureKey = PageView;
export const ALL_FEATURES: readonly FeatureKey[] = [
  'workbench',
  'compare',
  'webtoken',
  'runner',
  'mocks',
  'loadtest',
  'monitors',
  'soap',
  'docs',
];
export type RailTab = 'History' | 'Saved';

export interface FeatureDescriptor {
  key: FeatureKey;
  label: string;
  description: string;
  defaultEnabled: boolean;
  globallyEnabled?: boolean;
  enforcement: 'server+ui' | 'ui';
}

export type ProxyAuthConfig =
  | { type: 'none' }
  | { type: 'bearer'; token: string }
  | { type: 'basic'; username: string; password: string }
  | { type: 'api-key'; headerName: string; value: string };

export interface EnvironmentSummary {
  id: string;
  name: string;
  isActive: number;
  variableCount: number;
}

export interface EnvironmentVariable {
  id: string;
  key: string;
  value: string;
  hasValue?: boolean;
  isSecret: boolean;
  enabled: boolean;
  sortOrder?: number;
  keepExisting?: boolean;
}

export interface KeyValueRow {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
}

export interface AssertionResultItem {
  id: string;
  target: string;
  property: string | null;
  operator: string;
  expected: string | null;
  passed: boolean;
  actual: string | null;
  message: string;
}

export interface ProxyResponse {
  status: number;
  statusText: string;
  timeMs: number;
  sizeBytes: number;
  headers: Record<string, string>;
  body: string;
  assertions?: AssertionResultItem[];
}

export interface HistoryItem {
  id: string;
  method: HttpMethod;
  url: string;
  status: number;
  timeMs: number;
  response?: ProxyResponse;
  headers?: KeyValueRow[];
  auth?: ProxyAuthConfig;
  body?: string;
  allowPrivateNetwork?: boolean;
  responseBodyTruncated?: boolean;
}

export interface SavedSummary {
  id: string;
  name: string;
  method: HttpMethod;
  url: string;
  collectionId: string | null;
  sortOrder: number;
}

export interface SavedCollection {
  id: string;
  name: string;
  sortOrder: number;
}

export interface AdminUser {
  id: string;
  username: string;
  displayName: string;
  email?: string | null;
  phone?: string | null;
  role: 'admin' | 'user';
  isActive: number;
  isSystem?: number;
  features?: FeatureKey[];
}

export interface MockEndpoint {
  id: string;
  name: string;
  method: HttpMethod;
  statusCode: number;
  headers: KeyValueRow[];
  body: string;
  delayMs: number;
  isActive: boolean;
  hitCount: number;
  lastCalledAt: string | null;
  path: string;
  createdAt: string;
  updatedAt: string;
}
