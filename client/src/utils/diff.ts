export type DiffLineKind = 'same' | 'added' | 'removed' | 'empty';

export interface DiffLine {
  lineNumber: number | null;
  text: string;
  kind: DiffLineKind;
}

export interface DiffResult {
  left: DiffLine[];
  right: DiffLine[];
  added: number;
  removed: number;
  unchanged: number;
  tooLarge?: boolean;
}

const MAX_DIFF_LINES = 5000;
const MAX_LCS_CELLS = 4_000_000;

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (typeof value === 'object' && value !== null) {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = sortValue((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

export function canonicalizeJson(text: string, sortKeys: boolean): { value: string; error: string | null } {
  if (!text.trim()) return { value: '', error: null };
  try {
    const parsed: unknown = JSON.parse(text);
    const normalized = sortKeys ? sortValue(parsed) : parsed;
    return { value: JSON.stringify(normalized, null, 2), error: null };
  } catch (cause) {
    return {
      value: text,
      error: cause instanceof Error ? cause.message : 'Invalid JSON',
    };
  }
}

export function computeLineDiff(leftText: string, rightText: string): DiffResult {
  const leftLines = leftText.length === 0 ? [] : leftText.replace(/\r\n/g, '\n').split('\n');
  const rightLines = rightText.length === 0 ? [] : rightText.replace(/\r\n/g, '\n').split('\n');

  if (leftLines.length > MAX_DIFF_LINES || rightLines.length > MAX_DIFF_LINES) {
    return { left: [], right: [], added: 0, removed: 0, unchanged: 0, tooLarge: true };
  }

  // Trim identical prefix and suffix to keep the DP table small.
  let prefix = 0;
  while (prefix < leftLines.length && prefix < rightLines.length && leftLines[prefix] === rightLines[prefix]) {
    prefix += 1;
  }

  let leftEnd = leftLines.length;
  let rightEnd = rightLines.length;
  while (leftEnd > prefix && rightEnd > prefix && leftLines[leftEnd - 1] === rightLines[rightEnd - 1]) {
    leftEnd -= 1;
    rightEnd -= 1;
  }

  const midLeft = leftLines.slice(prefix, leftEnd);
  const midRight = rightLines.slice(prefix, rightEnd);

  const leftOut: DiffLine[] = [];
  const rightOut: DiffLine[] = [];
  let added = 0;
  let removed = 0;
  let unchanged = 0;

  for (let i = 0; i < prefix; i += 1) {
    leftOut.push({ lineNumber: i + 1, text: leftLines[i]!, kind: 'same' });
    rightOut.push({ lineNumber: i + 1, text: rightLines[i]!, kind: 'same' });
    unchanged += 1;
  }

  if (midLeft.length * midRight.length > MAX_LCS_CELLS) {
    return { left: [], right: [], added: 0, removed: 0, unchanged: 0, tooLarge: true };
  }

  // Compute LCS DP table on the differing middle section.
  const rows = midLeft.length;
  const cols = midRight.length;
  const width = cols + 1;
  const dp = new Uint32Array((rows + 1) * width);

  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = cols - 1; j >= 0; j -= 1) {
      if (midLeft[i] === midRight[j]) {
        dp[i * width + j] = dp[(i + 1) * width + (j + 1)]! + 1;
      } else {
        const down = dp[(i + 1) * width + j]!;
        const right = dp[i * width + (j + 1)]!;
        dp[i * width + j] = down >= right ? down : right;
      }
    }
  }

  let i = 0;
  let j = 0;
  let leftLineNo = prefix + 1;
  let rightLineNo = prefix + 1;
  while (i < rows && j < cols) {
    if (midLeft[i] === midRight[j]) {
      leftOut.push({ lineNumber: leftLineNo++, text: midLeft[i]!, kind: 'same' });
      rightOut.push({ lineNumber: rightLineNo++, text: midRight[j]!, kind: 'same' });
      unchanged += 1;
      i += 1;
      j += 1;
    } else if (dp[(i + 1) * width + j]! >= dp[i * width + (j + 1)]!) {
      leftOut.push({ lineNumber: leftLineNo++, text: midLeft[i]!, kind: 'removed' });
      rightOut.push({ lineNumber: null, text: '', kind: 'empty' });
      removed += 1;
      i += 1;
    } else {
      leftOut.push({ lineNumber: null, text: '', kind: 'empty' });
      rightOut.push({ lineNumber: rightLineNo++, text: midRight[j]!, kind: 'added' });
      added += 1;
      j += 1;
    }
  }

  while (i < rows) {
    leftOut.push({ lineNumber: leftLineNo++, text: midLeft[i]!, kind: 'removed' });
    rightOut.push({ lineNumber: null, text: '', kind: 'empty' });
    removed += 1;
    i += 1;
  }

  while (j < cols) {
    leftOut.push({ lineNumber: null, text: '', kind: 'empty' });
    rightOut.push({ lineNumber: rightLineNo++, text: midRight[j]!, kind: 'added' });
    added += 1;
    j += 1;
  }

  const suffixCount = leftLines.length - leftEnd;
  for (let k = 0; k < suffixCount; k += 1) {
    leftOut.push({ lineNumber: leftLineNo++, text: leftLines[leftEnd + k]!, kind: 'same' });
    rightOut.push({ lineNumber: rightLineNo++, text: rightLines[rightEnd + k]!, kind: 'same' });
    unchanged += 1;
  }

  return { left: leftOut, right: rightOut, added, removed, unchanged };
}
