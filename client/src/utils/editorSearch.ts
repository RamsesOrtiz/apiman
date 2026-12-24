import type { RefObject } from 'react';
import { openSearchPanel, search } from '@codemirror/search';
import { EditorView } from '@codemirror/view';
import type { ReactCodeMirrorRef } from '@uiw/react-codemirror';

/** Shared CodeMirror search extension configured at the top of the editor. */
export const editorSearchExtension = search({ top: true });

/** Shared CodeMirror line-wrapping extension for Wrap toggles. */
export const lineWrappingExtension = EditorView.lineWrapping;

/**
 * Opens CodeMirror's built-in search panel on an editor ref.
 * When `focusReplace` is true on an editable editor, moves focus to the Replace input.
 */
export function openEditorSearch(
  editorRef: RefObject<ReactCodeMirrorRef | null>,
  focusReplace = false,
): void {
  const view = editorRef.current?.view;
  if (!view) return;
  openSearchPanel(view);
  if (focusReplace && !view.state.readOnly) {
    window.requestAnimationFrame(() => {
      const replaceInput = view.dom.querySelector<HTMLInputElement>('.cm-search input[name="replace"]');
      replaceInput?.focus();
    });
  }
}

/** Checks whether text looks like JSON (by Content-Type header or lightweight parse). */
export function isJsonPayload(text: string, contentType?: string): boolean {
  if (contentType && /\bjson\b/i.test(contentType)) return true;
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (!((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']')))) {
    return false;
  }
  try {
    JSON.parse(trimmed);
    return true;
  } catch {
    return false;
  }
}
