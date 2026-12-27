import { useRef, useState } from 'react';
import type { HistoryItem, HttpMethod, KeyValueRow, ProxyAuthConfig, ProxyResponse, WorkView } from '../types';
import { toCurl } from '../utils/curl';
import { isRecord, prettyBody, readProxyResponse } from '../utils/http';

const UI_HEADERS = { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' } as const;

export interface RequestRunnerInput {
  method: HttpMethod;
  url: string;
  headers: KeyValueRow[];
  auth: ProxyAuthConfig;
  body: string;
  allowPrivateNetwork: boolean;
  savedRequestId?: string | null;
  onUnauthorized: () => void;
  onHistoryCreated: (entry: HistoryItem) => void;
  onHistorySelected: (id: string | null) => void;
  onHistoryTruncated: (truncated: boolean) => void;
  onWorkViewChange: (view: WorkView) => void;
}

/** Manages outbound proxy request execution, cancellation, response state, and copy/download helpers. */
export function useRequestRunner() {
  const [busy, setBusy] = useState(false);
  const [response, setResponse] = useState<ProxyResponse | null>(null);
  const [requestError, setRequestError] = useState('');
  const [copied, setCopied] = useState(false);
  const [curlCopied, setCurlCopied] = useState(false);
  const requestAbortRef = useRef<AbortController | null>(null);

  function cancelRequest() {
    requestAbortRef.current?.abort();
  }

  async function sendRequest(input: RequestRunnerInput) {
    if (busy) return;
    const controller = new AbortController();
    requestAbortRef.current = controller;
    setBusy(true);
    setRequestError('');
    setResponse(null);
    input.onWorkViewChange('Response');
    try {
      const trimmedUrl = input.url.trim();
      const hasTemplateVar = /\{\{\s*[A-Za-z0-9_.-]+\s*\}\}/.test(trimmedUrl);
      let finalUrl = trimmedUrl;
      if (!hasTemplateVar) {
        try {
          finalUrl = new URL(trimmedUrl).toString();
        } catch {
          throw new Error('Enter a complete URL, including http:// or https://.');
        }
      } else if (!trimmedUrl) {
        throw new Error('Enter a complete URL, including http:// or https://.');
      }

      const requestHeaders: Record<string, string> = {};
      for (const header of input.headers) {
        if (header.enabled && header.key.trim()) requestHeaders[header.key.trim()] = header.value;
      }

      const result = await fetch('/api/execute', {
        method: 'POST',
        signal: controller.signal,
        headers: UI_HEADERS,
        body: JSON.stringify({
          method: input.method,
          url: finalUrl,
          headers: requestHeaders,
          requestHeaders: input.headers,
          auth: input.auth,
          body: input.body,
          allowPrivateNetwork: input.allowPrivateNetwork,
          ...(input.savedRequestId ? { savedRequestId: input.savedRequestId } : {}),
        }),
      });
      const payload: unknown = await result.json();
      if (!result.ok) {
        if (result.status === 401) input.onUnauthorized();
        throw new Error(isRecord(payload) && typeof payload.error === 'string' ? payload.error : `Proxy error (${result.status})`);
      }

      const responseData = readProxyResponse(payload);
      if (isRecord(payload) && Array.isArray(payload.assertions)) {
        responseData.assertions = payload.assertions as ProxyResponse['assertions'];
      }
      setResponse(responseData);
      input.onHistoryTruncated(false);
      const historyId = isRecord(payload) && typeof payload.historyId === 'string' ? payload.historyId : '';
      input.onHistorySelected(historyId || null);
      if (historyId) {
        input.onHistoryCreated({
          id: historyId,
          method: input.method,
          url: finalUrl,
          status: responseData.status,
          timeMs: responseData.timeMs,
        });
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') setRequestError('Request cancelled.');
      else setRequestError(error instanceof Error ? error.message : 'The request could not be completed.');
    } finally {
      if (requestAbortRef.current === controller) requestAbortRef.current = null;
      setBusy(false);
    }
  }

  async function copyAsCurl(options: {
    method: HttpMethod;
    url: string;
    headers: KeyValueRow[];
    auth: ProxyAuthConfig;
    body: string;
  }) {
    const command = toCurl({ ...options, redactSecrets: true });
    try {
      await navigator.clipboard.writeText(command);
      setCurlCopied(true);
      window.setTimeout(() => setCurlCopied(false), 1400);
    } catch {
      setRequestError('Could not copy cURL command to clipboard.');
    }
  }

  async function copyResponse() {
    if (!response) return;
    try {
      await navigator.clipboard.writeText(prettyBody(response.body));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      setRequestError('Could not copy to the clipboard. Select the response text and copy it manually.');
    }
  }

  function downloadResponse() {
    if (!response) return;
    const contentType = (response.headers['content-type'] ?? '').toLowerCase();
    let isJson = contentType.includes('json');
    let content = response.body;
    try {
      content = JSON.stringify(JSON.parse(response.body) as unknown, null, 2);
      isJson = true;
    } catch {
      if (isJson) isJson = false;
    }
    const ext = isJson
      ? 'json'
      : contentType.includes('xml')
        ? 'xml'
        : contentType.includes('html')
          ? 'html'
          : contentType.includes('csv')
            ? 'csv'
            : 'txt';
    const mime = isJson
      ? 'application/json;charset=utf-8'
      : ext === 'xml'
        ? 'application/xml;charset=utf-8'
        : ext === 'html'
          ? 'text/html;charset=utf-8'
          : ext === 'csv'
            ? 'text/csv;charset=utf-8'
            : 'text/plain;charset=utf-8';
    const blob = new Blob([content], { type: mime });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = `apiman-response-${new Date().toISOString().slice(0, 10)}.${ext}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(objectUrl);
  }

  return {
    busy,
    response,
    setResponse,
    requestError,
    setRequestError,
    copied,
    curlCopied,
    sendRequest,
    cancelRequest,
    copyAsCurl,
    copyResponse,
    downloadResponse,
  };
}
