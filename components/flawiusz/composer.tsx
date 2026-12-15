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
  // Offered while the box is empty; typing anything else simply replaces it.
  const suggestion = draft ? undefined : chat.suggestion;
  const nearLimit = draft.length > userMessageLimit * 0.9;

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  function submit() {
    if (!draft.trim() || chat.busy) return;
    void chat.send(draft);
    setDraft("");
  }

  function acceptSuggestion() {
    if (!suggestion) return;
    setDraft(suggestion);
    inputRef.current?.focus();
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    submit();
  }

  function handleKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
      return;
    }
    // Only takes the key while a suggestion shows; once it is in the box, Tab moves on as usual.
    const plain = !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey;
    if (suggestion && plain && (event.key === "Tab" || event.key === "ArrowRight")) {
      event.preventDefault();
      acceptSuggestion();
    }
  }

  return (
    <form className="flawiusz-composer" onSubmit={handleSubmit}>
      <div className={`flawiusz-field${suggestion ? " suggesting" : ""}`}>
        <textarea
          ref={inputRef}
          aria-label="Message Flawiusz"
          placeholder={suggestion ?? placeholder}
          rows={1}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKey}
          maxLength={userMessageLimit}
          aria-describedby={nearLimit ? countId : undefined}
        />
        {suggestion && (
          <button type="button" className="flawiusz-suggestion-key" aria-label={`Use the suggested message: ${suggestion}`}
            title="Use this message (Tab or →)" onClick={acceptSuggestion}>
            Tab
          </button>
        )}
      </div>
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
