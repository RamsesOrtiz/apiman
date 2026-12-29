export type DocFontSize = 'sm' | 'base' | 'lg' | 'xl';
export type DocTextAlign = 'left' | 'center' | 'right' | 'justify';
export type DocTextColor = 'default' | 'sky' | 'emerald' | 'amber' | 'rose' | 'violet' | 'muted';

export interface DocLinkItem {
  kind: 'rest' | 'soap';
  requestId: string;
  name: string;
  method: string;
  url: string;
}

export interface DocSummary {
  id: string;
  title: string;
  tags: string[];
  fontSize: DocFontSize;
  textAlign: DocTextAlign;
  textColor: DocTextColor;
  isPinned: boolean;
  bodyLength: number;
  createdAt: string;
  updatedAt: string;
}

export interface DocDetail {
  id: string;
  title: string;
  body: string;
  tags: string[];
  fontSize: DocFontSize;
  textAlign: DocTextAlign;
  textColor: DocTextColor;
  isPinned: boolean;
  links: DocLinkItem[];
  createdAt: string;
  updatedAt: string;
}

export const FONT_SIZE_OPTIONS: ReadonlyArray<{ value: DocFontSize; label: string; className: string; printPx: string }> = [
  { value: 'sm', label: 'Small (12px)', className: 'text-xs', printPx: '12px' },
  { value: 'base', label: 'Normal (14px)', className: 'text-sm', printPx: '14px' },
  { value: 'lg', label: 'Large (16px)', className: 'text-base', printPx: '16px' },
  { value: 'xl', label: 'XL (20px)', className: 'text-xl', printPx: '20px' },
];

export const TEXT_ALIGN_OPTIONS: ReadonlyArray<{ value: DocTextAlign; label: string; className: string }> = [
  { value: 'left', label: 'Align left', className: 'text-left' },
  { value: 'center', label: 'Align center', className: 'text-center' },
  { value: 'right', label: 'Align right', className: 'text-right' },
  { value: 'justify', label: 'Justify', className: 'text-justify' },
];

export const TEXT_COLOR_OPTIONS: ReadonlyArray<{
  value: DocTextColor;
  label: string;
  className: string;
  swatchClass: string;
  printHex: string;
}> = [
  { value: 'default', label: 'Default', className: 'text-slate-100', swatchClass: 'bg-slate-100', printHex: '#111827' },
  { value: 'sky', label: 'Sky', className: 'text-sky-300', swatchClass: 'bg-sky-300', printHex: '#0369a1' },
  { value: 'emerald', label: 'Emerald', className: 'text-emerald-300', swatchClass: 'bg-emerald-300', printHex: '#047857' },
  { value: 'amber', label: 'Amber', className: 'text-amber-200', swatchClass: 'bg-amber-300', printHex: '#b45309' },
  { value: 'rose', label: 'Rose', className: 'text-rose-300', swatchClass: 'bg-rose-300', printHex: '#be123c' },
  { value: 'violet', label: 'Violet', className: 'text-violet-300', swatchClass: 'bg-violet-300', printHex: '#6d28d9' },
  { value: 'muted', label: 'Muted', className: 'text-slate-400', swatchClass: 'bg-slate-400', printHex: '#4b5563' },
];

export function fontSizeClass(size: DocFontSize): string {
  return FONT_SIZE_OPTIONS.find((o) => o.value === size)?.className ?? 'text-sm';
}

export function textAlignClass(align: DocTextAlign): string {
  return TEXT_ALIGN_OPTIONS.find((o) => o.value === align)?.className ?? 'text-left';
}

export function textColorClass(color: DocTextColor): string {
  return TEXT_COLOR_OPTIONS.find((o) => o.value === color)?.className ?? 'text-slate-100';
}

export function fontSizePrintPx(size: DocFontSize): string {
  return FONT_SIZE_OPTIONS.find((o) => o.value === size)?.printPx ?? '14px';
}

export function textColorPrintHex(color: DocTextColor): string {
  return TEXT_COLOR_OPTIONS.find((o) => o.value === color)?.printHex ?? '#111827';
}
