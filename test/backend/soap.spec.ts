import http from 'node:http';
import process from 'node:process';
import { expect, test } from '@playwright/test';
import { getTokenFor, getValidToken } from './support';

test.describe('SOAP / XML & WSDL API (v8 Wave 5)', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers.');

  test('SOAP-01: parses local WSDL, rejects XXE DOCTYPE, blocks metadata SSRF, enforces feature access 403, and logs audit', async ({
    request,
  }) => {
    const adminToken = await getValidToken(request);
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };

    const stamp = Date.now();
    const userName = `soapu${stamp}`;
    const password = 'soap-password-123';
    const createRes = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userName, displayName: 'SOAP User', password, role: 'user' },
    });
    expect(createRes.status()).toBe(201);
    const userId = (await createRes.json()).id as string;

    const wsdlServer = http.createServer((req, res) => {
      if (req.url === '/xxe.wsdl') {
        res.writeHead(200, { 'Content-Type': 'text/xml' });
        res.end('<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "1">]><definitions/>');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/xml' });
      res.end(`<?xml version="1.0"?>
        <definitions xmlns="http://schemas.xmlsoap.org/wsdl/" xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/" targetNamespace="http://test.local/svc">
          <binding name="B" type="P">
            <operation name="Ping"><soap:operation soapAction="urn:Ping"/></operation>
          </binding>
          <service name="S">
            <port name="P" binding="B"><soap:address location="http://127.0.0.1:${(wsdlServer.address() as { port: number }).port}/ping"/></port>
          </service>
        </definitions>`);
    });
    await new Promise<void>((resolve) => wsdlServer.listen(0, '127.0.0.1', resolve));
    const port = (wsdlServer.address() as { port: number }).port;

    try {
      const userToken = await getTokenFor(request, userName, password);
      const userHeaders = { Authorization: `Bearer ${userToken}` };

      // Metadata SSRF blocked.
      expect(
        (await request.post('/api/soap/wsdl', {
          headers: userHeaders,
          data: { url: 'http://169.254.169.254/latest/meta-data/', allowPrivateNetwork: true },
        })).status(),
      ).toBe(403);

      // XXE DOCTYPE rejected with 400.
      const xxeRes = await request.post('/api/soap/wsdl', {
        headers: userHeaders,
        data: { url: `http://127.0.0.1:${port}/xxe.wsdl`, allowPrivateNetwork: true },
      });
      expect(xxeRes.status()).toBe(400);
      expect((await xxeRes.json()).error).toContain('XXE');

      // Valid local WSDL returns parsed operation.
      const okRes = await request.post('/api/soap/wsdl', {
        headers: userHeaders,
        data: { url: `http://127.0.0.1:${port}/calc.wsdl`, allowPrivateNetwork: true },
      });
      expect(okRes.status()).toBe(200);
      const parsed = (await okRes.json()) as { soapVersion: string; operations: Array<{ name: string; soapAction: string }> };
      expect(parsed.soapVersion).toBe('1.1');
      expect(parsed.operations[0]?.name).toBe('Ping');
      expect(parsed.operations[0]?.soapAction).toBe('urn:Ping');

      // Audit event logged.
      const auditText = await (await request.get('/api/admin/audit?action=soap.wsdl_checked&limit=10', { headers: adminHeaders })).text();
      expect(auditText).toContain('soap.wsdl_checked');

      // Feature revocation -> 403.
      await request.put(`/api/admin/users/${userId}/features`, {
        headers: adminHeaders,
        data: { features: ['workbench'] },
      });
      const revokedToken = await getTokenFor(request, userName, password);
      expect(
        (await request.post('/api/soap/wsdl', {
          headers: { Authorization: `Bearer ${revokedToken}` },
          data: { url: `http://127.0.0.1:${port}/calc.wsdl`, allowPrivateNetwork: true },
        })).status(),
      ).toBe(403);
    } finally {
      await new Promise<void>((resolve) => wsdlServer.close(() => resolve()));
      await request.delete(`/api/admin/users/${userId}`, { headers: adminHeaders });
    }
  });
});
