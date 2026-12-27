import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { WsdlValidationError, parseWsdlDocument } from '../../server/dist/wsdl.js';

const SAMPLE_WSDL_11 = `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://schemas.xmlsoap.org/wsdl/"
             xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/"
             targetNamespace="http://example.com/calc">
  <portType name="CalcPortType">
    <operation name="Add"/>
  </portType>
  <binding name="CalcBinding" type="CalcPortType">
    <soap:binding style="document" transport="http://schemas.xmlsoap.org/soap/http"/>
    <operation name="Add">
      <soap:operation soapAction="http://example.com/calc/Add"/>
    </operation>
  </binding>
  <service name="CalcService">
    <port name="CalcPort" binding="CalcBinding">
      <soap:address location="http://example.com/soap/calc"/>
    </port>
  </service>
</definitions>`;

describe('WSDL parser (XXE-safe)', () => {
  it('parses SOAP 1.1 operations, action, and endpoint URL', () => {
    const parsed = parseWsdlDocument(SAMPLE_WSDL_11);
    assert.equal(parsed.soapVersion, '1.1');
    assert.equal(parsed.targetNamespace, 'http://example.com/calc');
    assert.equal(parsed.serviceUrl, 'http://example.com/soap/calc');
    assert.equal(parsed.operations.length, 1);
    assert.equal(parsed.operations[0]?.name, 'Add');
    assert.equal(parsed.operations[0]?.soapAction, 'http://example.com/calc/Add');
    assert.equal(parsed.operations[0]?.contentType, 'text/xml; charset=utf-8');
    assert.ok(parsed.operations[0]?.envelope.includes('tns:Add'));
  });

  it('rejects DOCTYPE and ENTITY declarations (XXE protection)', () => {
    const xxe = `<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><definitions/>`;
    assert.throws(() => parseWsdlDocument(xxe), WsdlValidationError);
  });

  it('rejects non-WSDL documents', () => {
    assert.throws(() => parseWsdlDocument('<hello>world</hello>'), WsdlValidationError);
    assert.throws(() => parseWsdlDocument('   '), WsdlValidationError);
  });
});
