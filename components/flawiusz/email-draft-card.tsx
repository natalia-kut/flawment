import type { ChatEmailDraft } from "./use-flawiusz-chat";

/** An email Flawiusz wrote: nothing leaves until the user clicks Send. */
export function EmailDraftCard({ draft, onSend }: { draft: ChatEmailDraft; onSend: () => void }) {
  const done = Boolean(draft.sent) && !draft.failed?.length;
  return <section className="flawiusz-email" aria-label="Email draft">
    <dl>
      <dt>To</dt>
      <dd>{draft.to.map((person) => person.name).join(", ")}</dd>
      <dt>Subject</dt>
      <dd>{draft.subject}</dd>
    </dl>
    <p className="flawiusz-email-body">{draft.body}</p>
    {draft.error && <p role="alert" className="flawiusz-error">{draft.error}</p>}
    {done
      ? <p className="flawiusz-email-sent" role="status">Sent to {draft.sent} {draft.sent === 1 ? "person" : "people"}.</p>
      : <div className="flawiusz-plan-actions">
        <button type="button" className="primary-button" disabled={draft.sending} onClick={onSend}>
          {draft.sending ? "Sending…" : draft.failed?.length ? "Send to the rest" : "Send"}
        </button>
      </div>}
  </section>;
}
