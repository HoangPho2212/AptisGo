import { useEffect, useRef } from 'react';

import {
  EMPTY_TUTOR_HISTORY_MESSAGE,
  MAX_TUTOR_MESSAGE_CHARS,
  TUTOR_CHAT_STATUS,
  validateTutorMessage,
} from './tutorChatViewState.js';

const PRIMARY_BUTTON =
  'rounded-xl bg-teal-400 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-teal-300 focus-visible:ring-2 focus-visible:ring-teal-300 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40';
const SECONDARY_BUTTON =
  'rounded-xl border border-white/10 px-4 py-2.5 text-sm font-semibold text-slate-200 transition hover:border-white/20 hover:bg-white/[0.05] focus-visible:ring-2 focus-visible:ring-teal-400/60 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40';

function fallbackNotice(message) {
  return message.blocked
    ? 'The AI reply was blocked by the answer guard. Showing the saved explanation instead.'
    : 'The AI tutor is unavailable right now. Showing the saved explanation instead.';
}

export default function TutorChatDrawer({
  question,
  questionNumber,
  conversation,
  sendDisabled = false,
  onDraftChange,
  onSend,
  onRetry,
  onClose,
}) {
  const panelRef = useRef(null);
  const inputRef = useRef(null);
  const logRef = useRef(null);
  const onCloseRef = useRef(onClose);

  onCloseRef.current = onClose;

  useEffect(() => {
    const previouslyFocused = document.activeElement;

    inputRef.current?.focus();

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current?.();
        return;
      }

      if (event.key !== 'Tab') {
        return;
      }

      const focusable = panelRef.current
        ? Array.from(
            panelRef.current.querySelectorAll(
              'button:not([disabled]), textarea:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
            )
          )
        : [];

      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      const inside = panelRef.current?.contains(active);

      if (event.shiftKey) {
        if (!inside || active === first) {
          event.preventDefault();
          last.focus();
        }
      } else if (!inside || active === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);

      if (previouslyFocused instanceof HTMLElement && previouslyFocused.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, []);

  useEffect(() => {
    const node = logRef.current;

    if (node && typeof node.scrollTo === 'function') {
      node.scrollTo({ top: node.scrollHeight, behavior: 'smooth' });
    }
  }, [conversation?.messages?.length, conversation?.status]);

  if (!question || !conversation) {
    return null;
  }

  const draft = conversation.draft;
  const messages = conversation.messages;
  const sending = conversation.status === TUTOR_CHAT_STATUS.SENDING;
  const errored = conversation.status === TUTOR_CHAT_STATUS.ERROR;
  const lastMessage = messages[messages.length - 1] ?? null;
  const canRetry = errored && lastMessage?.role === 'user' && !sending;

  function handleSubmit(event) {
    event.preventDefault();

    if (sendDisabled) {
      return;
    }

    const validation = validateTutorMessage(draft);

    if (!validation.value) {
      return;
    }

    onSend?.(validation.value);
  }

  return (
    <div
      data-tutor-chat-backdrop=""
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/70 p-0 backdrop-blur-sm sm:p-4"
      onClick={() => onCloseRef.current?.()}
    >
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tutor-chat-title"
        onClick={(event) => event.stopPropagation()}
        className="flex h-full w-full max-w-lg flex-col border-l border-white/10 bg-slate-900 shadow-2xl shadow-black/50 sm:rounded-2xl sm:border"
      >
        <header className="flex items-start justify-between gap-3 border-b border-white/10 p-4">
          <div className="min-w-0">
            <h2 id="tutor-chat-title" className="text-lg font-semibold text-white">
              Ask AI tutor
            </h2>
            <p className="mt-1 text-xs leading-5 text-slate-400">
              Question {questionNumber} · {question.prompt}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close AI tutor"
            onClick={() => onCloseRef.current?.()}
            className="shrink-0 rounded-xl border border-white/10 px-3 py-1.5 text-xs font-semibold text-slate-300 transition hover:border-white/20 hover:bg-white/[0.05] focus-visible:ring-2 focus-visible:ring-teal-400/60 focus-visible:outline-none"
          >
            ✕
          </button>
        </header>

        <div
          ref={logRef}
          role="log"
          aria-label="Conversation history"
          aria-live="polite"
          className="flex-1 space-y-3 overflow-y-auto p-4"
        >
          {messages.length === 0 ? (
            <p className="rounded-xl border border-dashed border-white/15 bg-slate-950/30 p-4 text-sm leading-6 text-slate-400">
              {EMPTY_TUTOR_HISTORY_MESSAGE}
            </p>
          ) : null}

          {messages.map((message, index) => {
            const isUser = message.role === 'user';
            const isFallback = !isUser && message.source === 'fallback';

            return (
              <div
                key={`${message.role}-${index}`}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                <p className="mb-1 text-[10px] font-semibold tracking-[0.14em] text-slate-500 uppercase">
                  {isUser ? 'You' : isFallback ? 'Fallback hint' : 'AI tutor'}
                </p>
                <div
                  className={`max-w-[90%] rounded-2xl px-4 py-2.5 text-sm leading-6 whitespace-pre-wrap ${
                    isUser
                      ? 'bg-teal-400/15 text-teal-50'
                      : isFallback
                        ? 'border border-amber-400/25 bg-amber-400/10 text-amber-50'
                        : 'border border-white/10 bg-slate-950/60 text-slate-100'
                  }`}
                >
                  {message.content}
                </div>
                {isFallback ? (
                  <p className="mt-1 max-w-[90%] text-xs leading-5 text-amber-200">
                    {fallbackNotice(message)}
                  </p>
                ) : null}
              </div>
            );
          })}

          {sending ? (
            <p role="status" className="text-xs font-medium text-teal-200">
              Tutor is thinking…
            </p>
          ) : null}
        </div>

        {errored && conversation.error ? (
          <div
            role="alert"
            className="mx-4 mb-3 rounded-xl border border-rose-400/30 bg-rose-400/10 px-3 py-2 text-sm text-rose-100"
          >
            <p>{conversation.error.message}</p>
            {conversation.error.details.length > 0 ? (
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
                {conversation.error.details.map((detail) => (
                  <li key={detail}>{detail}</li>
                ))}
              </ul>
            ) : null}
            {canRetry ? (
              <button
                type="button"
                onClick={() => onRetry?.()}
                disabled={sending}
                className={`${SECONDARY_BUTTON} mt-2`}
              >
                Try again
              </button>
            ) : null}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} noValidate className="border-t border-white/10 p-4">
          <label
            htmlFor="tutor-chat-input"
            className="mb-1.5 block text-sm font-medium text-slate-200"
          >
            Message the AI tutor
          </label>
          <textarea
            id="tutor-chat-input"
            ref={inputRef}
            rows={3}
            maxLength={MAX_TUTOR_MESSAGE_CHARS}
            value={draft}
            disabled={sending}
            placeholder="Ask a question about this question…"
            onChange={(event) => onDraftChange?.(event.target.value)}
            className="w-full rounded-xl border border-white/10 bg-slate-950/60 px-4 py-3 text-sm leading-6 text-slate-100 outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-400/20 disabled:cursor-not-allowed disabled:opacity-60"
          />
          <div className="mt-2 flex items-center justify-between gap-3">
            <span className="text-[10px] text-slate-500">
              {draft.length} / {MAX_TUTOR_MESSAGE_CHARS}
            </span>
            <button
              type="submit"
              disabled={sendDisabled || sending}
              aria-busy={sending}
              className={PRIMARY_BUTTON}
            >
              {sending ? 'Sending…' : 'Send'}
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}
