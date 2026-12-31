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
      data: { username: userName, email: userName + '@example.com', displayName: 'SOAP User', password, role: 'user' },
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

  test('SOAP-02: isolated soap_history, saved CRUD with wsdlUrl, snapshots redaction/cap, and cross-user 404', async ({
    request,
  }) => {
    const adminToken = await getValidToken(request);
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };
    const stamp = Date.now();
    const userAName = `soapa${stamp}`;
    const userBName = `soapb${stamp}`;
    const password = 'soap-password-123';

    const createA = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userAName, email: userAName + '@example.com', displayName: 'SOAP A', password, role: 'user' },
    });
    const createB = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userBName, email: userBName + '@example.com', displayName: 'SOAP B', password, role: 'user' },
    });
    expect(createA.status()).toBe(201);
    expect(createB.status()).toBe(201);
    const userAId = (await createA.json()).id as string;
    const userBId = (await createB.json()).id as string;

    const echoServer = http.createServer((_req, res) => {
      res.writeHead(200, {
        'Content-Type': 'text/xml; charset=utf-8',
        Authorization: 'Bearer super-secret-upstream-token',
      });
      res.end('<soap:Envelope><soap:Body><Ok>true</Ok></soap:Body></soap:Envelope>');
    });
    await new Promise<void>((resolve) => echoServer.listen(0, '127.0.0.1', resolve));
    const port = (echoServer.address() as { port: number }).port;
    const endpointUrl = `http://127.0.0.1:${port}/service`;
    const wsdlUrl = `http://127.0.0.1:${port}/service?wsdl`;

    try {
      const tokenA = await getTokenFor(request, userAName, password);
      const tokenB = await getTokenFor(request, userBName, password);
      const headersA = { Authorization: `Bearer ${tokenA}` };
      const headersB = { Authorization: `Bearer ${tokenB}` };

      // Execute SOAP request -> isolated soap_history, REST /api/history stays empty.
      const execRes = await request.post('/api/soap/execute', {
        headers: headersA,
        data: {
          method: 'POST',
          url: endpointUrl,
          wsdlUrl,
          headers: [{ key: 'Content-Type', value: 'text/xml; charset=utf-8', enabled: true }],
          body: '<soap:Envelope/>',
          allowPrivateNetwork: true,
        },
      });
      expect(execRes.status()).toBe(200);
      const execData = (await execRes.json()) as { historyId: string; status: number };
      expect(execData.status).toBe(200);
      expect(execData.historyId).toBeTruthy();

      const soapHist = (await (await request.get('/api/soap/history', { headers: headersA })).json()) as {
        items: Array<{ id: string; wsdlUrl: string | null }>;
      };
      expect(soapHist.items.length).toBe(1);
      expect(soapHist.items[0]?.wsdlUrl).toBe(wsdlUrl);

      const restHist = (await (await request.get('/api/history', { headers: headersA })).json()) as unknown[];
      expect(Array.isArray(restHist)).toBe(true);
      expect(restHist.length).toBe(0);

      // Cross-user 404 on history.
      expect((await request.get(`/api/soap/history/${execData.historyId}`, { headers: headersB })).status()).toBe(404);
      expect((await request.delete(`/api/soap/history/${execData.historyId}`, { headers: headersB })).status()).toBe(404);

      // Saved CRUD with wsdlUrl.
      const saveRes = await request.post('/api/soap/saved', {
        headers: headersA,
        data: {
          name: 'Ping SOAP',
          method: 'POST',
          url: endpointUrl,
          wsdlUrl,
          headers: [{ key: 'Content-Type', value: 'text/xml', enabled: true }],
          body: '<ping/>',
          allowPrivateNetwork: true,
        },
      });
      expect(saveRes.status()).toBe(201);
      const savedId = (await saveRes.json()).id as string;

      const gotSaved = (await (await request.get(`/api/soap/saved/${savedId}`, { headers: headersA })).json()) as {
        name: string;
        wsdlUrl: string | null;
      };
      expect(gotSaved.name).toBe('Ping SOAP');
      expect(gotSaved.wsdlUrl).toBe(wsdlUrl);

      // Cross-user 404 on saved.
      expect((await request.get(`/api/soap/saved/${savedId}`, { headers: headersB })).status()).toBe(404);
      expect((await request.patch(`/api/soap/saved/${savedId}`, { headers: headersB, data: { name: 'Hack' } })).status()).toBe(404);
      expect((await request.delete(`/api/soap/saved/${savedId}`, { headers: headersB })).status()).toBe(404);

      // Snapshot redaction + cap of 10.
      const snapRes = await request.post(`/api/soap/saved/${savedId}/snapshots`, {
        headers: headersA,
        data: {
          label: 'baseline-1',
          statusCode: 200,
          headers: { 'content-type': 'text/xml', authorization: 'Bearer secret' },
          body: '<ok/>',
        },
      });
      expect(snapRes.status()).toBe(201);
      const snapData = (await snapRes.json()) as { id: string; headers: Record<string, string> };
      expect(snapData.headers.authorization).toBe('[REDACTED]');

      // Cross-user 404 on snapshot.
      expect((await request.get(`/api/soap/saved/${savedId}/snapshots`, { headers: headersB })).status()).toBe(404);
      expect((await request.delete(`/api/soap/snapshots/${snapData.id}`, { headers: headersB })).status()).toBe(404);

      // Fill up to 10 snapshots and assert 11th returns 409.
      for (let i = 2; i <= 10; i++) {
        const r = await request.post(`/api/soap/saved/${savedId}/snapshots`, {
          headers: headersA,
          data: { label: `baseline-${i}`, statusCode: 200, headers: {}, body: `<ok>${i}</ok>` },
        });
        expect(r.status()).toBe(201);
      }
      const capRes = await request.post(`/api/soap/saved/${savedId}/snapshots`, {
        headers: headersA,
        data: { label: 'baseline-11', statusCode: 200, headers: {}, body: '<ok>11</ok>' },
      });
      expect(capRes.status()).toBe(409);

      // Delete snapshot & test collections / duplicate / reorder / export.
      expect((await request.delete(`/api/soap/snapshots/${snapData.id}`, { headers: headersA })).status()).toBe(200);

      // JSON format is rejected for SOAP; XML and TXT are supported.
      expect((await request.get('/api/soap/history/export?format=json', { headers: headersA })).status()).toBe(400);
      const exportXml = await request.get('/api/soap/history/export?format=xml&redact=true', { headers: headersA });
      expect(exportXml.status()).toBe(200);
      expect(exportXml.headers()['content-type']).toContain('application/xml');
      const xmlText = await exportXml.text();
      expect(xmlText).toContain('<soapHistory');
      expect(xmlText).toContain('[REDACTED]');
      const exportTxt = await request.get('/api/soap/history/export?format=txt&redact=true', { headers: headersA });
      expect(exportTxt.status()).toBe(200);

      const colRes = await request.post('/api/soap/collections', { headers: headersA, data: { name: 'Billing SOAP' } });
      expect(colRes.status()).toBe(201);
      const colId = (await colRes.json()).id as string;
      expect((await request.get('/api/soap/collections', { headers: headersA })).status()).toBe(200);
      expect((await request.patch(`/api/soap/collections/${colId}`, { headers: headersA, data: { name: 'Billing v2' } })).status()).toBe(200);
      expect((await request.put('/api/soap/collections/reorder', { headers: headersA, data: { orderedIds: [colId] } })).status()).toBe(200);

      const dupRes = await request.post(`/api/soap/saved/${savedId}/duplicate`, { headers: headersA });
      expect(dupRes.status()).toBe(201);
      const dupId = (await dupRes.json()).id as string;
      expect((await request.put('/api/soap/saved/reorder', { headers: headersA, data: { collectionId: colId, orderedIds: [dupId, savedId] } })).status()).toBe(200);

      expect((await request.delete(`/api/soap/saved/${dupId}`, { headers: headersA })).status()).toBe(200);
      expect((await request.delete(`/api/soap/saved/${savedId}`, { headers: headersA })).status()).toBe(200);
      expect((await request.delete(`/api/soap/collections/${colId}`, { headers: headersA })).status()).toBe(200);

      // Audit events recorded.
      const savedCreatedAudit = await (await request.get('/api/admin/audit?action=soap.saved_created&limit=10', { headers: adminHeaders })).text();
      expect(savedCreatedAudit).toContain('soap.saved_created');
      const snapCreatedAudit = await (await request.get('/api/admin/audit?action=soap.snapshot_created&limit=10', { headers: adminHeaders })).text();
      expect(snapCreatedAudit).toContain('soap.snapshot_created');
    } finally {
      await new Promise<void>((resolve) => echoServer.close(() => resolve()));
      await request.delete(`/api/admin/users/${userAId}`, { headers: adminHeaders });
      await request.delete(`/api/admin/users/${userBId}`, { headers: adminHeaders });
    }
  });
});
