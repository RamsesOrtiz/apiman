import type { DocLinkItem } from './docStyles';

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function stripMarkdownToText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/^```[^\n]*\n?/, '').replace(/```$/, '').trim())
    .replace(/^:::(?:left|center|right|justify|size-sm|size-base|size-lg|size-xl)\s*$/gim, '')
    .replace(/^:::\s*$/gm, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s*\[!(NOTE|WARNING)\]\s*/gim, '$1: ')
    .replace(/^>\s?/gm, '')
    .replace(/^\s*[-*]\s+\[([ xX])\]\s+/gm, (_m, mark: string) => `[${mark.toLowerCase() === 'x' ? 'x' : ' '}] `)
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function buildMarkdownExport(input: {
  title: string;
  tags: string[];
  body: string;
  links: DocLinkItem[];
}): string {
  const parts: string[] = [`# ${input.title || 'Untitled Document'}`];
  if (input.tags.length > 0) {
    parts.push(`Tags: ${input.tags.map((t) => `#${t}`).join(' ')}`);
  }
  if (input.body.trim()) {
    parts.push('', input.body.trimEnd());
  }
  if (input.links.length > 0) {
    parts.push('', '## Linked Requests');
    for (const link of input.links) {
      parts.push(`- [${link.kind.toUpperCase()}] ${link.method} ${link.name} — ${link.url}`);
    }
  }
  return `${parts.join('\n')}\n`;
}

export function buildPlainTextExport(input: {
  title: string;
  tags: string[];
  body: string;
  links: DocLinkItem[];
}): string {
  const parts: string[] = [input.title || 'Untitled Document'];
  if (input.tags.length > 0) {
    parts.push(`Tags: ${input.tags.join(', ')}`);
  }
  const cleanBody = stripMarkdownToText(input.body);
  if (cleanBody) {
    parts.push('', cleanBody);
  }
  if (input.links.length > 0) {
    parts.push('', 'Linked Requests:');
    for (const link of input.links) {
      parts.push(`- [${link.kind.toUpperCase()}] ${link.method} ${link.name} (${link.url})`);
    }
  }
  return `${parts.join('\n')}\n`;
}

export function safeFilename(title: string, ext: 'txt' | 'md'): string {
  const slug = (title || 'document')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${slug || 'document'}.${ext}`;
}
