import type { RefObject } from 'react';
import { Send } from 'lucide-react';
import { MAX_MESSAGE_LEN, MAX_TITLE_LEN } from './ticketMeta';

export function TicketCreateForm({
  isAdmin,
  maxOpenPerUser,
  titleInputRef,
  title,
  message,
  busy,
  onTitleChange,
  onMessageChange,
  onSubmit,
}: {
  isAdmin: boolean;
  maxOpenPerUser: number;
  titleInputRef: RefObject<HTMLInputElement | null>;
  title: string;
  message: string;
  busy: boolean;
  onTitleChange: (value: string) => void;
  onMessageChange: (value: string) => void;
  onSubmit: () => void;
}) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
      className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto"
    >
      <div>
        <h3 className="text-sm font-semibold text-slate-100">Create a Support Ticket</h3>
        <p className="mt-0.5 text-xs text-slate-400">
          Text only — images and file attachments are not supported. Max {MAX_MESSAGE_LEN} characters and 10 messages per ticket.
          {!isAdmin && ` Open ticket limit: ${maxOpenPerUser}.`}
        </p>
      </div>

      <label className="space-y-1 text-xs text-slate-300">
        <span>Title</span>
        <input
          ref={titleInputRef}
          type="text"
          required
          maxLength={MAX_TITLE_LEN}
          value={title}
          onChange={(e) => onTitleChange(e.target.value)}
          placeholder="Short summary of your issue or request"
          className="form-input h-9 w-full px-3 text-xs"
        />
      </label>

      <label className="flex min-h-0 flex-1 flex-col space-y-1 text-xs text-slate-300">
        <div className="flex items-center justify-between">
          <span>Message</span>
          <span className="text-[11px] text-slate-400">
            {message.length} / {MAX_MESSAGE_LEN}
          </span>
        </div>
        <textarea
          required
          maxLength={MAX_MESSAGE_LEN}
          value={message}
          onChange={(e) => onMessageChange(e.target.value)}
          placeholder="Describe your issue or request in detail…"
          className="form-input min-h-[140px] w-full flex-1 resize-y p-3 text-xs"
        />
      </label>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={busy || !title.trim() || !message.trim()}
          className="send-button inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-4 text-xs font-semibold text-white disabled:opacity-45"
        >
          <Send size={13} aria-hidden="true" /> Submit Ticket
        </button>
      </div>
    </form>
  );
}
