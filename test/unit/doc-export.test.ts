import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildMarkdownExport,
  buildPlainTextExport,
  countWords,
  safeFilename,
  stripMarkdownToText,
} from '../../client/src/components/docs/docExport.ts';

test('countWords counts whitespace-separated words accurately', () => {
  assert.equal(countWords(''), 0);
  assert.equal(countWords('   \n\t '), 0);
  assert.equal(countWords('Hello   apiman\nworld'), 3);
});

test('stripMarkdownToText removes formatting syntax cleanly', () => {
  const md = ':::center\n:::size-xl\n# Title\n:::\n:::\n\n:::justify\n**Bold** and *italic* and ~~gone~~ with `code`.\n:::\n\n- [x] Done\n- [ ] Todo\n- Item\n> [!WARNING] Care\n[Docs](https://example.com/docs)';
  const txt = stripMarkdownToText(md);
  assert.ok(txt.includes('Title'));
  assert.ok(!txt.includes(':::center'));
  assert.ok(!txt.includes(':::size-xl'));
  assert.ok(!txt.includes(':::justify'));
  assert.ok(!txt.includes(':::'));
  assert.ok(txt.includes('Bold and italic and gone with code.'));
  assert.ok(txt.includes('[x] Done'));
  assert.ok(txt.includes('[ ] Todo'));
  assert.ok(txt.includes('• Item'));
  assert.ok(txt.includes('WARNING: Care'));
  assert.ok(txt.includes('Docs (https://example.com/docs)'));
  assert.ok(!txt.includes('**'));
  assert.ok(!txt.includes('~~'));
});

test('buildMarkdownExport and buildPlainTextExport include title, tags, and linked requests', () => {
  const input = {
    title: 'Auth Runbook',
    tags: ['auth', 'prod'],
    body: '**Step 1**: Call token endpoint.',
    links: [{ kind: 'rest' as const, requestId: '1', name: 'Get Token', method: 'POST', url: 'https://api.example.com/token' }],
  };
  const md = buildMarkdownExport(input);
  assert.ok(md.startsWith('# Auth Runbook\nTags: #auth #prod'));
  assert.ok(md.includes('## Linked Requests'));
  assert.ok(md.includes('[REST] POST Get Token — https://api.example.com/token'));

  const txt = buildPlainTextExport(input);
  assert.ok(txt.startsWith('Auth Runbook\nTags: auth, prod'));
  assert.ok(txt.includes('Step 1: Call token endpoint.'));
  assert.ok(txt.includes('[REST] POST Get Token (https://api.example.com/token)'));
});

test('safeFilename creates slugified names with expected extension', () => {
  assert.equal(safeFilename('My API Runbook / v2!', 'txt'), 'my-api-runbook-v2.txt');
  assert.equal(safeFilename('   ', 'md'), 'document.md');
});
