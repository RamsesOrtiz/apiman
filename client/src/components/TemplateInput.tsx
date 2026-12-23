import { forwardRef, useRef, type InputHTMLAttributes } from 'react';
import { TEMPLATE_VAR_REGEX } from '../utils/templateHighlight';

function renderHighlightedSegments(text: string) {
  if (!text.includes('{{')) return text;
  const nodes: Array<string | { key: number; token: string }> = [];
  TEMPLATE_VAR_REGEX.lastIndex = 0;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TEMPLATE_VAR_REGEX.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    nodes.push({ key: match.index, token: match[0] });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes.map((part) =>
    typeof part === 'string' ? (
      part
    ) : (
      <span key={part.key} className="env-var-token">
        {part.token}
      </span>
    ),
  );
}

export const TemplateInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function TemplateInput({ value = '', className = '', onScroll, ...rest }, ref) {
    const backdropRef = useRef<HTMLDivElement>(null);
    const stringValue = String(value);

    return (
      <div className="relative flex min-w-0 flex-1 items-center overflow-hidden">
        <div
          ref={backdropRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-pre font-mono text-sm text-slate-100"
        >
          {stringValue ? renderHighlightedSegments(stringValue) : null}
        </div>
        <input
          ref={ref}
          value={value}
          onScroll={(event) => {
            if (backdropRef.current) {
              backdropRef.current.scrollLeft = event.currentTarget.scrollLeft;
            }
            onScroll?.(event);
          }}
          className={`relative z-10 min-w-0 flex-1 bg-transparent font-mono text-sm text-transparent caret-slate-100 outline-none selection:bg-sky-500/35 placeholder:text-slate-500 ${className}`}
          {...rest}
        />
      </div>
    );
  },
);
