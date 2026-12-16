"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { ChatLog } from "./chat-log";
import { Composer } from "./composer";
import { FullChat } from "./full-chat";
import { ResizeIcon } from "./resize-icon";
import { StarterQuestions } from "./starter-questions";
import type { FlawiuszChat } from "./use-flawiusz-chat";
import "./flawiusz.css";

const hintKey = "flawiusz-hint-dismissed";

function subscribeToStorage(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

// Launcher and slide-in panel, used on every page except the dashboard.
export function FlawiuszPanel({
  chat,
  open,
  onOpenChange,
  onOpenTemplate,
}: {
  chat: FlawiuszChat;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenTemplate: (templateId: string) => void;
}) {
  // Remembered for the tab: the panel unmounts on the dashboard, which would bring the hint back.
  const storedDismissal = useSyncExternalStore(subscribeToStorage, () => sessionStorage.getItem(hintKey) === "1", () => false);
  const [dismissedNow, setDismissedNow] = useState(false);
  const hintDismissed = dismissedNow || storedDismissal;
  function dismissHint() {
    setDismissedNow(true);
    try {
      sessionStorage.setItem(hintKey, "1");
    } catch {
      // Storage blocked: the hint comes back next time, nothing worse.
    }
  }
  const [expanded, setExpanded] = useState(false);
  const showHint = !hintDismissed && chat.messages.length === 0;
  const panelRef = useRef<HTMLElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const wasOpen = useRef(open);

  // Closing hands the keyboard back to the launcher, unless the user clicked somewhere else.
  useEffect(() => {
    if (wasOpen.current && !open) {
      const active = document.activeElement;
      if (!active || active === document.body || panelRef.current?.contains(active)) launcherRef.current?.focus();
    }
    wasOpen.current = open;
  }, [open]);

  // On a phone the panel covers the whole screen: the page behind it is out of reach.
  useEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel?.parentElement) return;
    const narrow = window.matchMedia("(max-width: 720px)");
    const others = [...panel.parentElement.children].filter(
      (element): element is HTMLElement => element instanceof HTMLElement && element !== panel && !element.inert,
    );
    const apply = () => others.forEach((element) => { element.inert = narrow.matches; });
    apply();
    narrow.addEventListener("change", apply);
    return () => {
      narrow.removeEventListener("change", apply);
      others.forEach((element) => { element.inert = false; });
    };
  }, [open]);

  function startNewChat() {
    chat.reset();
    // The button disappears with the conversation; the keyboard goes on to the message box.
    panelRef.current?.querySelector("textarea")?.focus();
  }

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target || panelRef.current?.contains(target) || target.closest("dialog[open]")) return;
      onOpenChange(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open, onOpenChange]);

  return (
    <>
      {/* Stays mounted while the panel is open, so closing can give it the focus back. */}
      <div className="flawiusz-launcher" hidden={open}>
        {showHint && (
          <div className="flawiusz-hint">
            <button type="button" className="flawiusz-hint-body" onClick={() => onOpenChange(true)}>
              Need a hand? <strong>Ask Flawiusz</strong>
            </button>
            <button type="button" className="flawiusz-hint-close" aria-label="Dismiss" onClick={dismissHint}>
              ×
            </button>
          </div>
        )}
        <button
          ref={launcherRef}
          type="button"
          className="flawiusz-fab"
          aria-label="Chat with Flawiusz"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => onOpenChange(true)}
        >
          <Image src="/flawiusz.png" alt="" width={64} height={64} />
          {chat.busy && <span className="flawiusz-fab-dot" aria-hidden="true" />}
        </button>
      </div>

      <aside
        ref={panelRef}
        id={panelId}
        className={`flawiusz-panel${open ? " open" : ""}`}
        aria-label="Chat with Flawiusz"
        inert={!open}
        // Escape in a dialog inside the panel (a template preview) closes only that dialog.
        onKeyDown={(event) => {
          if (event.key === "Escape" && !(event.target as Element).closest("dialog")) onOpenChange(false);
        }}
      >
        <header className="flawiusz-panel-header">
          <Image src="/flawiusz.png" alt="" width={40} height={40} />
          <div>
            <h2>Flawiusz</h2>
            <p>Your project assistant</p>
          </div>
          {chat.messages.length > 0 && (
            <button type="button" className="flawiusz-icon-button" onClick={startNewChat}>
              New chat
            </button>
          )}
          <button type="button" className="flawiusz-icon-button flawiusz-expand" aria-haspopup="dialog" aria-label="Expand chat" title="Expand chat"
            onClick={() => setExpanded(true)}>
            <ResizeIcon />
          </button>
          <button
            type="button"
            className="flawiusz-icon-button close"
            aria-label="Close chat"
            onClick={() => onOpenChange(false)}
          >
            ×
          </button>
        </header>

        {chat.messages.length === 0 ? (
          <div className="flawiusz-empty">
            <Image src="/flawiusz.png" alt="" width={72} height={72} />
            <p>
              <strong>Hi, I&apos;m Flawiusz!</strong> I can answer questions about your projects, deadlines and team,
              and draft document templates for you.
            </p>
            <StarterQuestions chat={chat} />
          </div>
        ) : (
          !expanded && <ChatLog chat={chat} className="in-panel" onOpenTemplate={onOpenTemplate} onOpenProject={() => onOpenChange(false)} />
        )}

        <Composer autoFocus={open} chat={chat} placeholder="Ask Flawiusz…" />
      </aside>
      {open && expanded && <FullChat chat={chat} onClose={() => setExpanded(false)} onOpenTemplate={(id) => {
        setExpanded(false);
        onOpenTemplate(id);
      }} />}
    </>
  );
}
