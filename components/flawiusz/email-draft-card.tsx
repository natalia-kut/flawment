import type { ChatEmailDraft } from "./use-flawiusz-chat";

/** An email Flawiusz wrote, editable in place: nothing leaves until the user clicks Send. */
export function EmailDraftCard({ draft, onEdit, onSend }: {
  draft: ChatEmailDraft;
  onEdit: (edit: { subject?: string; body?: string }) => void;
  onSend: () => void;
}) {
  const done = Boolean(draft.sent) && !draft.failed?.length;
  // Once it reached someone, the others get the same text.
  const editable = !draft.sent;
  return <section className="flawiusz-email" aria-label="Email draft">
    <dl>
      <dt>To</dt>
      <dd>{draft.to.map((person) => person.name).join(", ")}</dd>
      {!editable && <>
        <dt>Subject</dt>
        <dd>{draft.subject}</dd>
      </>}
    </dl>
    {editable ? <>
      <label className="flawiusz-email-field">Subject
        <input value={draft.subject} maxLength={150} disabled={draft.sending} onChange={(event) => onEdit({ subject: event.target.value })} />
      </label>
      <label className="flawiusz-email-field">Message
        <textarea value={draft.body} maxLength={5000} rows={8} disabled={draft.sending} onChange={(event) => onEdit({ body: event.target.value })} />
      </label>
    </> : <p className="flawiusz-email-body">{draft.body}</p>}
    {draft.error && <p role="alert" className="flawiusz-error">{draft.error}</p>}
    {done
      ? <p className="flawiusz-email-sent" role="status">Sent to {draft.sent} {draft.sent === 1 ? "person" : "people"}.</p>
      : <div className="flawiusz-plan-actions">
        <button type="button" className="primary-button" disabled={draft.sending || !draft.subject.trim() || !draft.body.trim()} onClick={onSend}>
          {draft.sending ? "Sending…" : draft.failed?.length ? "Send to the rest" : "Send"}
        </button>
      </div>}
  </section>;
}
