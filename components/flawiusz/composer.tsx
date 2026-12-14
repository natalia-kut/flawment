"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { userMessageLimit } from "@/lib/flawiusz/conversation";
import type { FlawiuszChat } from "./use-flawiusz-chat";
import "./flawiusz.css";

export function Composer({
  chat,
  placeholder,
  autoFocus = false,
}: {
  chat: FlawiuszChat;
  placeholder: string;
  autoFocus?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const countId = useId();
  const nearLimit = draft.length > userMessageLimit * 0.9;

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  function submit() {
    if (!draft.trim() || chat.busy) return;
    void chat.send(draft);
    setDraft("");
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    submit();
  }

  function handleKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <form className="flawiusz-composer" onSubmit={handleSubmit}>
      <textarea
        ref={inputRef}
        aria-label="Message Flawiusz"
        placeholder={placeholder}
        rows={1}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={handleKey}
        maxLength={userMessageLimit}
        aria-describedby={nearLimit ? countId : undefined}
      />
      {nearLimit && (
        <span className="flawiusz-count" id={countId} aria-live="polite">
          {draft.length} / {userMessageLimit}
        </span>
      )}
      {/* Separate keys: React must not turn the clicked Stop into Send, which would submit the draft. */}
      {chat.busy ? (
        <button key="stop" type="button" className="secondary-button" onClick={(event) => {
          event.preventDefault();
          chat.stop();
        }}>
          Stop
        </button>
      ) : (
        <button key="send" type="submit" className="primary-button" disabled={!draft.trim()}>
          Send
        </button>
      )}
    </form>
  );
}
