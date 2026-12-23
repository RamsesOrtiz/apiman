import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => element.offsetParent !== null);
}

export function ModalFrame({
  open,
  role,
  labelledBy,
  describedBy,
  onClose,
  initialFocusRef,
  className = 'panel w-full max-w-sm shadow-2xl',
  children,
}: {
  open: boolean;
  role: 'dialog' | 'alertdialog';
  labelledBy: string;
  describedBy?: string;
  onClose: () => void;
  initialFocusRef: { current: HTMLElement | null };
  /** Classes for the dialog panel; defaults to a small centered panel. */
  className?: string;
  children: ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = window.requestAnimationFrame(() => {
      initialFocusRef.current?.focus();
    });

    function onKeyDown(event: KeyboardEvent) {
      // Only the topmost (last in document order) modal handles keys, so nested dialogs close one at a time.
      const modals = document.querySelectorAll('[data-apiman-modal="true"]');
      if (modals.length > 0 && modals[modals.length - 1] !== containerRef.current) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (event.key === 'Tab' && containerRef.current) {
        const focusables = getFocusableElements(containerRef.current);
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        const active = document.activeElement;

        if (event.shiftKey) {
          if (active === first || !containerRef.current.contains(active)) {
            event.preventDefault();
            last.focus();
          }
        } else if (active === last || !containerRef.current.contains(active)) {
          event.preventDefault();
          first.focus();
        }
      }
    }

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKeyDown, true);
      if (previousFocus && previousFocus.isConnected) {
        previousFocus.focus();
      }
    };
  }, [open, initialFocusRef]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] grid place-items-center bg-black/65 p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={containerRef}
        role={role}
        aria-modal="true"
        data-apiman-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        className={className}
      >
        {children}
      </div>
    </div>
  );
}

export interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'default';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'default',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const titleId = useId();
  const descriptionId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  return (
    <ModalFrame
      open={open}
      role={tone === 'danger' ? 'alertdialog' : 'dialog'}
      labelledBy={titleId}
      describedBy={descriptionId}
      onClose={() => { if (!busy) onCancel(); }}
      initialFocusRef={tone === 'danger' ? cancelRef : confirmRef}
    >
      <div className="panel-heading flex items-center justify-between gap-2 px-4 py-3">
        <h2 id={titleId} className="text-sm font-semibold text-slate-100">{title}</h2>
        <button
          type="button"
          aria-label="Close dialog"
          disabled={busy}
          onClick={onCancel}
          className="icon-button -mr-1.5 !h-8 !w-8"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="px-4 py-4">
        <p id={descriptionId} className="text-sm leading-5 text-slate-300">{description}</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="secondary-button min-w-[84px]"
          >
            {cancelLabel}
          </button>
          <button
            ref={confirmRef}
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={
              tone === 'danger'
                ? 'inline-flex min-h-[36px] min-w-[84px] items-center justify-center gap-1.5 rounded-lg border border-rose-400/40 bg-rose-500/20 px-3 text-sm font-semibold text-rose-100 transition hover:bg-rose-500/30 disabled:opacity-60'
                : 'send-button inline-flex min-h-[36px] min-w-[84px] items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-white'
            }
          >
            {busy ? <span className="spinner" aria-hidden="true" /> : null}
            {confirmLabel}
          </button>
        </div>
      </div>
    </ModalFrame>
  );
}

export interface PromptModalProps {
  open: boolean;
  title: string;
  label: string;
  initialValue?: string;
  placeholder?: string;
  maxLength?: number;
  submitLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  onSubmit: (value: string) => void;
  onCancel: () => void;
}

export function PromptModal({
  open,
  title,
  label,
  initialValue = '',
  placeholder = '',
  maxLength = 120,
  submitLabel = 'Save',
  cancelLabel = 'Cancel',
  busy = false,
  onSubmit,
  onCancel,
}: PromptModalProps) {
  const titleId = useId();
  const inputId = useId();
  const errorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setValue(initialValue);
      setError('');
    }
  }, [open, initialValue]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) {
      setError(`${label} cannot be empty.`);
      inputRef.current?.focus();
      return;
    }
    setError('');
    onSubmit(trimmed);
  }

  return (
    <ModalFrame
      open={open}
      role="dialog"
      labelledBy={titleId}
      onClose={() => { if (!busy) onCancel(); }}
      initialFocusRef={inputRef}
    >
      <div className="panel-heading flex items-center justify-between gap-2 px-4 py-3">
        <h2 id={titleId} className="text-sm font-semibold text-slate-100">{title}</h2>
        <button
          type="button"
          aria-label="Close dialog"
          disabled={busy}
          onClick={onCancel}
          className="icon-button -mr-1.5 !h-8 !w-8"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <form onSubmit={handleSubmit} className="px-4 py-4">
        <label htmlFor={inputId} className="block text-sm text-slate-300">{label}</label>
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          value={value}
          maxLength={maxLength}
          placeholder={placeholder}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => {
            setValue(event.target.value);
            if (error) setError('');
          }}
          className="form-input mt-2 !h-10"
        />
        {error && (
          <p id={errorId} role="alert" className="mt-2 text-xs text-rose-200">{error}</p>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="secondary-button min-w-[84px]"
          >
            {cancelLabel}
          </button>
          <button
            type="submit"
            disabled={busy}
            className="send-button inline-flex min-h-[36px] min-w-[84px] items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-white"
          >
            {busy ? <span className="spinner" aria-hidden="true" /> : null}
            {submitLabel}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}
