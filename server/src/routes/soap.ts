import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { writeAudit } from '../auth.js';
import { requireFeature } from '../features.js';
import { ProxyAbortedError, ProxyUpstreamError, ProxyValidationError, executeProxyRequest } from '../proxy.js';
import { WsdlValidationError, parseWsdlDocument } from '../wsdl.js';
import { apiError, isPlainObject, parseBody } from './shared.js';

export function registerSoapRoutes(api: Hono<{ Variables: { userId: string } }>): void {
  const guard = requireFeature('soap');
  api.use('/soap', guard);
  api.use('/soap/*', guard);

  api.post('/soap/wsdl', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const body = await parseBody(c);
    if (
      !isPlainObject(body) ||
      typeof body.url !== 'string' ||
      !body.url.trim() ||
      (body.allowPrivateNetwork !== undefined && typeof body.allowPrivateNetwork !== 'boolean')
    ) {
      return apiError(c, 'Valid WSDL URL is required.');
    }

    const wsdlUrl = body.url.trim();
    const allowPrivateNetwork = body.allowPrivateNetwork === true;

    try {
      const res = await executeProxyRequest(
        {
          method: 'GET',
          url: wsdlUrl,
          headers: { Accept: 'application/xml, text/xml, */*' },
          body: '',
          allowPrivateNetwork,
        },
        c.req.raw.signal,
      );
      if (res.status >= 400) {
        return apiError(c, `Failed to fetch WSDL (HTTP ${res.status} ${res.statusText}).`, 400);
      }
      const parsed = parseWsdlDocument(res.body, wsdlUrl.replace(/\?wsdl$/i, ''));
      let host = '';
      try {
        host = new URL(wsdlUrl).host;
      } catch {
        host = '';
      }
      writeAudit('soap.wsdl_checked', uid, uid, {
        host,
        operationCount: parsed.operations.length,
        soapVersion: parsed.soapVersion,
      });
      return c.json(parsed);
    } catch (err) {
      if (err instanceof WsdlValidationError) {
        return apiError(c, err.message, 400);
      }
      if (err instanceof ProxyAbortedError) {
        return apiError(c, err.message, 400);
      }
      if (err instanceof ProxyValidationError) {
        return apiError(c, err.message, err.statusCode);
      }
      if (err instanceof ProxyUpstreamError) {
        return apiError(c, err.message, 400);
      }
      return apiError(c, 'Could not fetch or parse WSDL document.', 400);
    }
  });
}
