import { Fragment, type ReactNode } from 'react';

export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export type InlineToken =
  | { type: 'text'; value: string }
  | { type: 'bold'; value: string }
  | { type: 'italic'; value: string }
  | { type: 'strike'; value: string }
  | { type: 'code'; value: string }
  | { type: 'link'; label: string; url: string };

export function tokenizeInline(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|~~[^~]+~~|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', value: text.slice(lastIndex, match.index) });
    }
    const raw = match[0];
    if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push({ type: 'code', value: raw.slice(1, -1) });
    } else if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push({ type: 'bold', value: raw.slice(2, -2) });
    } else if (raw.startsWith('~~') && raw.endsWith('~~')) {
      tokens.push({ type: 'strike', value: raw.slice(2, -2) });
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      tokens.push({ type: 'italic', value: raw.slice(1, -1) });
    } else if (raw.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(raw);
      if (linkMatch && isSafeHttpUrl(linkMatch[2]!)) {
        tokens.push({ type: 'link', label: linkMatch[1]!, url: linkMatch[2]!.trim() });
      } else {
        tokens.push({ type: 'text', value: raw });
      }
    } else {
      tokens.push({ type: 'text', value: raw });
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: 'text', value: text.slice(lastIndex) });
  }
  return tokens;
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  return tokenizeInline(text).map((tok, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (tok.type) {
      case 'bold':
        return <strong key={key} className="font-semibold">{tok.value}</strong>;
      case 'italic':
        return <em key={key} className="italic">{tok.value}</em>;
      case 'strike':
        return <del key={key} className="line-through opacity-80">{tok.value}</del>;
      case 'code':
        return (
          <code key={key} className="rounded bg-white/10 px-1 py-0.5 font-mono text-[0.9em] text-sky-200">
            {tok.value}
          </code>
        );
      case 'link':
        return (
          <a
            key={key}
            href={tok.url}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-sky-400/60 underline-offset-2 hover:text-sky-200"
          >
            {tok.label}
          </a>
        );
      default:
        return <Fragment key={key}>{tok.value}</Fragment>;
    }
  });
}

const ALIGN_BLOCK_CLASSES: Record<'left' | 'center' | 'right' | 'justify', string> = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
  justify: 'text-justify',
};

const SIZE_BLOCK_CLASSES: Record<'sm' | 'base' | 'lg' | 'xl', string> = {
  sm: 'text-xs',
  base: 'text-sm',
  lg: 'text-base',
  xl: 'text-xl',
};

const BLOCK_DIRECTIVE_RE = /^:::(left|center|right|justify|size-sm|size-base|size-lg|size-xl)\s*$/i;

function parseMarkdownBlocks(lines: string[], keySeed: string): ReactNode[] {
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;

    // Directive block: :::left|center|right|justify or :::size-sm|size-base|size-lg|size-xl ... :::
    const dirStart = BLOCK_DIRECTIVE_RE.exec(line.trim());
    if (dirStart) {
      const directive = dirStart[1]!.toLowerCase();
      const innerLines: string[] = [];
      let depth = 1;
      i += 1;
      while (i < lines.length && depth > 0) {
        const t = lines[i]!.trim();
        if (BLOCK_DIRECTIVE_RE.test(t)) {
          depth += 1;
          innerLines.push(lines[i]!);
        } else if (t === ':::') {
          depth -= 1;
          if (depth > 0) innerLines.push(lines[i]!);
        } else {
          innerLines.push(lines[i]!);
        }
        i += 1;
      }
      const cls = directive.startsWith('size-')
        ? SIZE_BLOCK_CLASSES[directive.slice(5) as 'sm' | 'base' | 'lg' | 'xl']
        : ALIGN_BLOCK_CLASSES[directive as 'left' | 'center' | 'right' | 'justify'];
      blocks.push(
        <div key={`${keySeed}-dir-${i}`} className={`space-y-2 ${cls}`}>
          {parseMarkdownBlocks(innerLines, `${keySeed}-dir-${i}`)}
        </div>,
      );
      continue;
    }

    // Fenced code block
    if (line.trimStart().startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i]!.trimStart().startsWith('```')) {
        codeLines.push(lines[i]!);
        i += 1;
      }
      i += 1;
      blocks.push(
        <pre key={`${keySeed}-code-${i}`} className="overflow-x-auto rounded-lg border border-white/10 bg-black/30 p-3 text-left font-mono text-[0.88em] text-slate-200">
          <code>{codeLines.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    // Blank line
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Heading
    const headingMatch = /^(#{1,3})\s+(.*)$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const text = headingMatch[2]!;
      const cls =
        level === 1
          ? 'text-[1.45em] font-bold leading-snug'
          : level === 2
            ? 'text-[1.25em] font-semibold leading-snug'
            : 'text-[1.1em] font-semibold leading-snug';
      blocks.push(
        <div key={`${keySeed}-h-${i}`} className={cls}>
          {renderInline(text, `${keySeed}-h-${i}`)}
        </div>,
      );
      i += 1;
      continue;
    }

    // Blockquote / Callout
    if (line.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i]!.startsWith('>')) {
        quoteLines.push(lines[i]!.replace(/^>\s?/, ''));
        i += 1;
      }
      const first = quoteLines[0] ?? '';
      const calloutMatch = /^\[!(NOTE|WARNING)\]\s*(.*)$/i.exec(first);
      if (calloutMatch) {
        const kind = calloutMatch[1]!.toUpperCase();
        const rest = [calloutMatch[2]!, ...quoteLines.slice(1)].filter(Boolean);
        blocks.push(
          <aside
            key={`${keySeed}-call-${i}`}
            className={`rounded-lg border px-3 py-2 text-left ${
              kind === 'WARNING'
                ? 'border-amber-400/40 bg-amber-500/10 text-amber-100'
                : 'border-sky-400/40 bg-sky-500/10 text-sky-100'
            }`}
          >
            <p className="mb-0.5 text-[0.8em] font-bold uppercase tracking-wide">{kind}</p>
            {rest.map((r, idx) => (
              <p key={idx}>{renderInline(r, `${keySeed}-call-${i}-${idx}`)}</p>
            ))}
          </aside>,
        );
      } else {
        blocks.push(
          <blockquote key={`${keySeed}-q-${i}`} className="border-l-2 border-sky-400/50 pl-3 italic opacity-90">
            {quoteLines.map((q, idx) => (
              <p key={idx}>{renderInline(q, `${keySeed}-q-${i}-${idx}`)}</p>
            ))}
          </blockquote>,
        );
      }
      continue;
    }

    // Checklist or Bullet list
    if (/^\s*[-*]\s+/.test(line)) {
      const items: Array<{ checked: boolean | null; text: string }> = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i]!)) {
        const raw = lines[i]!.replace(/^\s*[-*]\s+/, '');
        const checkMatch = /^\[([ xX])\]\s+(.*)$/.exec(raw);
        if (checkMatch) {
          items.push({ checked: checkMatch[1]!.toLowerCase() === 'x', text: checkMatch[2]! });
        } else {
          items.push({ checked: null, text: raw });
        }
        i += 1;
      }
      const isChecklist = items.some((it) => it.checked !== null);
      blocks.push(
        <ul key={`${keySeed}-ul-${i}`} className={isChecklist ? 'space-y-1' : 'list-disc space-y-1 pl-5'}>
          {items.map((it, idx) => (
            <li key={idx} className={it.checked !== null ? 'flex items-start gap-2' : ''}>
              {it.checked !== null && (
                <input
                  type="checkbox"
                  readOnly
                  checked={it.checked}
                  aria-label={it.checked ? 'Completed item' : 'Incomplete item'}
                  className="mt-1 accent-emerald-400"
                />
              )}
              <span>{renderInline(it.text, `${keySeed}-ul-${i}-${idx}`)}</span>
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Numbered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i]!)) {
        items.push(lines[i]!.replace(/^\s*\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={`${keySeed}-ol-${i}`} className="list-decimal space-y-1 pl-5">
          {items.map((it, idx) => (
            <li key={idx}>{renderInline(it, `${keySeed}-ol-${i}-${idx}`)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraph
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() !== '' &&
      !BLOCK_DIRECTIVE_RE.test(lines[i]!.trim()) &&
      lines[i]!.trim() !== ':::' &&
      !lines[i]!.trimStart().startsWith('```') &&
      !/^(#{1,3})\s+/.test(lines[i]!) &&
      !lines[i]!.startsWith('>') &&
      !/^\s*[-*]\s+/.test(lines[i]!) &&
      !/^\s*\d+\.\s+/.test(lines[i]!)
    ) {
      paraLines.push(lines[i]!);
      i += 1;
    }
    blocks.push(
      <p key={`${keySeed}-p-${i}`} className="leading-relaxed">
        {paraLines.map((p, idx) => (
          <Fragment key={idx}>
            {idx > 0 && <br />}
            {renderInline(p, `${keySeed}-p-${i}-${idx}`)}
          </Fragment>
        ))}
      </p>,
    );
  }

  return blocks;
}

export function SafeMarkdown({
  content,
  className = '',
}: {
  content: string;
  className?: string;
}) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks = parseMarkdownBlocks(lines, 'root');

  return (
    <div className={`space-y-3 break-words ${className}`}>
      {blocks.length === 0 ? (
        <p className="italic opacity-60">Nothing to preview yet.</p>
      ) : (
        blocks
      )}
    </div>
  );
}
