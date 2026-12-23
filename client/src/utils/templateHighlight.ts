import { Decoration, ViewPlugin, type DecorationSet, type EditorView, type ViewUpdate } from '@codemirror/view';
import { RangeSetBuilder } from '@codemirror/state';

export const TEMPLATE_VAR_REGEX = /\{\{\s*[A-Za-z0-9_.-]+\s*\}\}/g;

const varMark = Decoration.mark({ class: 'cm-env-var' });

function buildDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  for (const { from, to } of view.visibleRanges) {
    const text = view.state.doc.sliceString(from, to);
    TEMPLATE_VAR_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = TEMPLATE_VAR_REGEX.exec(text)) !== null) {
      builder.add(from + match.index, from + match.index + match[0].length, varMark);
    }
  }
  return builder.finish();
}

export const templateVarExtension = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildDecorations(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = buildDecorations(update.view);
      }
    }
  },
  {
    decorations: (value) => value.decorations,
  },
);
