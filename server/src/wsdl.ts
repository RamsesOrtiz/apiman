export interface WsdlOperation {
  name: string;
  soapAction: string;
  endpointUrl: string;
  method: 'POST';
  contentType: string;
  envelope: string;
}

export interface ParsedWsdl {
  targetNamespace: string;
  serviceUrl: string;
  soapVersion: '1.1' | '1.2';
  operations: WsdlOperation[];
}

export class WsdlValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WsdlValidationError';
  }
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function readAttr(attrs: string, name: string): string | null {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const m = re.exec(attrs);
  return m ? (m[1] ?? m[2] ?? '') : null;
}

function buildSoapEnvelope(opName: string, targetNamespace: string, soapVersion: '1.1' | '1.2'): string {
  const soapNs =
    soapVersion === '1.2'
      ? 'http://www.w3.org/2003/05/soap-envelope'
      : 'http://schemas.xmlsoap.org/soap/envelope/';
  const nsAttr = targetNamespace ? ` xmlns:tns="${escapeXmlAttr(targetNamespace)}"` : '';
  const bodyTag = targetNamespace ? `tns:${opName}` : opName;
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    `<soap:Envelope xmlns:soap="${soapNs}"${nsAttr}>`,
    '  <soap:Header/>',
    '  <soap:Body>',
    `    <${bodyTag}>`,
    '      <!-- Fill operation parameters here -->',
    `    </${bodyTag}>`,
    '  </soap:Body>',
    '</soap:Envelope>',
  ].join('\n');
}

/**
 * Pure, XXE-safe WSDL parser.
 * Rejects DOCTYPE and ENTITY declarations outright (zero entity expansion, zero external fetches).
 */
export function parseWsdlDocument(xml: string, fallbackUrl = ''): ParsedWsdl {
  const trimmed = xml.trim();
  if (!trimmed) {
    throw new WsdlValidationError('WSDL document is empty.');
  }
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(trimmed)) {
    throw new WsdlValidationError('Rejected WSDL: DOCTYPE and ENTITY declarations are not allowed (XXE protection).');
  }

  const defMatch = /<(?:\w+:)?definitions\b([^>]*)>/i.exec(trimmed);
  if (!defMatch) {
    throw new WsdlValidationError('Document does not look like a WSDL (<definitions> element missing).');
  }
  const targetNamespace = readAttr(defMatch[1] ?? '', 'targetNamespace') ?? '';

  // Detect SOAP 1.2 vs 1.1.
  const isSoap12 =
    /http:\/\/schemas\.xmlsoap\.org\/wsdl\/soap12\//i.test(trimmed) ||
    /http:\/\/www\.w3\.org\/2003\/05\/soap-envelope/i.test(trimmed);
  const soapVersion: '1.1' | '1.2' = isSoap12 ? '1.2' : '1.1';

  // Extract first service endpoint location.
  let serviceUrl = fallbackUrl;
  const addrMatch = /<(?:\w+:)?address\b([^>]*)\/?>/i.exec(trimmed);
  const locAttr = addrMatch ? readAttr(addrMatch[1] ?? '', 'location') : null;
  if (locAttr && /^https?:\/\//i.test(locAttr.trim())) {
    serviceUrl = locAttr.trim();
  }

  // Extract operations and associated soapAction from bindings first, then portType fallback.
  const opMap = new Map<string, string>();
  const opBlockPattern = /<(?:\w+:)?operation\b((?:[^>"']|"[^"]*"|'[^']*')*?)(?<!\/)>([\s\S]*?)<\/(?:\w+:)?operation>/gi;
  let opMatch: RegExpExecArray | null;
  while ((opMatch = opBlockPattern.exec(trimmed)) !== null) {
    const name = readAttr(opMatch[1] ?? '', 'name')?.trim();
    if (!name || !/^[A-Za-z0-9_.:-]+$/.test(name)) continue;
    const inner = opMatch[2] ?? '';
    const innerSoapOp = /<(?:\w+:)?operation\b([^>]*)\/?>/i.exec(inner);
    const soapAction = innerSoapOp ? (readAttr(innerSoapOp[1] ?? '', 'soapAction') ?? '') : '';
    const existing = opMap.get(name);
    if (existing === undefined || (!existing && soapAction)) {
      opMap.set(name, soapAction);
    }
  }

  // Self-closing operation tags inside portType/binding as fallback.
  const selfClosingPattern = /<(?:\w+:)?operation\b([^>]*)\/>/gi;
  while ((opMatch = selfClosingPattern.exec(trimmed)) !== null) {
    const name = readAttr(opMatch[1] ?? '', 'name')?.trim();
    if (!name || !/^[A-Za-z0-9_.:-]+$/.test(name)) continue;
    if (!opMap.has(name)) {
      const soapAction = readAttr(opMatch[1] ?? '', 'soapAction') ?? '';
      opMap.set(name, soapAction);
    }
  }

  const contentType =
    soapVersion === '1.2' ? 'application/soap+xml; charset=utf-8' : 'text/xml; charset=utf-8';

  const operations: WsdlOperation[] = [...opMap.entries()].slice(0, 100).map(([name, soapAction]) => ({
    name,
    soapAction,
    endpointUrl: serviceUrl,
    method: 'POST',
    contentType,
    envelope: buildSoapEnvelope(name, targetNamespace, soapVersion),
  }));

  if (operations.length === 0) {
    throw new WsdlValidationError('No WSDL operations were found in the document.');
  }

  return { targetNamespace, serviceUrl, soapVersion, operations };
}
