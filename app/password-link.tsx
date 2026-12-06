"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { inviteAction, passwordLinkAction, type PasswordLinkState } from "@/lib/auth/actions";
import type { PeopleDirectory } from "@/lib/people/data";
import { NAME_PATTERN, NAME_RULE } from "@/lib/auth/names";
import { submitInPlace } from "@/components/ui/submit-in-place";
import { closeOnBackdrop } from "@/components/ui/backdrop";
import { openModal } from "@/components/ui/use-modal";
import { OFFLINE, reach } from "@/components/ui/offline";

/**
 * A one-time link to set a password, shown once. It was emailed when SMTP is set up;
 * the super admin can still copy it, for when the email does not arrive.
 */
export function PasswordLinkBox({ link, name }: { link: PasswordLinkState; name?: string }) {
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // It appears at the foot of a dialog that may scroll: show all of it, down to the dialog's own margin.
  useEffect(() => {
    const dialog = ref.current?.closest("dialog");
    if (dialog) dialog.scrollTo({ top: dialog.scrollHeight, behavior: "smooth" });
  }, [link.token]);
  if (!link.token) return null;
  const url = `${window.location.origin}/set-password?token=${link.token}`;
  const until = new Date(link.expires!).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const who = name || "them";
  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied(true); } catch { setCopied(false); }
  }
  return <div ref={ref} className="api-token-new" role="status">
    <p>{link.emailedTo ? <>Emailed to {link.emailedTo}. </> : link.mailFailed ? <>The email could not be sent. </> : null}
      {link.kind === "INVITE"
        ? `${link.emailedTo ? "If it does not arrive, send" : "Send"} this link to ${who}: it lets them choose a password and sign in.`
        : `${link.emailedTo ? "If it does not arrive, send" : "Send"} this link to ${who}: it lets them choose a new password. Their current one works until then.`}
      {` It works once, until ${until}, and will not be shown again.`}</p>
    <div className="api-token-value">
      <code>{url}</code>
      <button type="button" className="secondary-button" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
    </div>
  </div>;
}

/** In the edit dialog: a reset link for someone who forgot their password, or a new invitation. */
export function PasswordLinkControl({ userId, firstName, invited }: { userId: number; firstName: string; invited: boolean }) {
  const [link, setLink] = useState<PasswordLinkState>({});
  const [pending, setPending] = useState(false);
  function create() {
    setPending(true);
    startTransition(async () => {
      setLink(await reach(() => passwordLinkAction(userId), { error: OFFLINE }));
      setPending(false);
    });
  }
  return <section className="password-link-control">
    <h3>Password</h3>
    <p className="field-help">{invited
      ? `${firstName} has not set a password yet. Generate a new invitation link and send it to them. Any earlier link stops working.`
      : `Generate a link ${firstName} can use to set a new password. Any earlier link stops working.`}</p>
    {link.error && <p className="form-error" role="alert">{link.error}</p>}
    {link.token ? <PasswordLinkBox link={link} name={firstName} />
      : <button type="button" className="secondary-button" disabled={pending} onClick={create}>
        {pending ? "Creating…" : invited ? "Generate invitation link" : "Generate new password link"}
      </button>}
  </section>;
}

/** A super admin creates someone's account and gets the link that lets them set a password. */
export function InviteDialog({ directory, onClose }: { directory: PeopleDirectory; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [username, setUsername] = useState("");
  const [typedUsername, setTypedUsername] = useState(false);
  const [state, action, pending] = useActionState(
    (previous: PasswordLinkState, data: FormData) => reach(() => inviteAction(previous, data), { error: OFFLINE }), {});
  useEffect(() => openModal(ref.current!), []);

  return <dialog ref={ref} className="project-dialog" aria-labelledby="invite-title" onCancel={onClose} {...closeOnBackdrop(onClose)}>
    <div className="project-dialog-content">
      <div className="project-dialog-heading"><h2 id="invite-title">Add a person</h2><button type="button" className="dialog-close" onClick={onClose} aria-label="Close dialog">×</button></div>
      {state.token ? <>
        <PasswordLinkBox link={state} name={state.name} />
        <div className="dialog-actions"><button type="button" className="primary-button" onClick={onClose}>Done</button></div>
      </> : <form action={action} onSubmit={submitInPlace(action)} className="workspace-form">
        <p>Creates the account and a one-time link, emailed to them when email is set up. With it they choose their own password: nobody else knows it.</p>
        <fieldset disabled={pending}>
          <div className="form-row">
            <label>First name<input name="first_name" required maxLength={80} pattern={NAME_PATTERN} title={NAME_RULE} autoFocus /></label>
            <label>Last name<input name="last_name" required maxLength={80} pattern={NAME_PATTERN} title={NAME_RULE} /></label>
          </div>
          <div className="form-row">
            <label>Email<input name="email" type="email" required maxLength={254} onChange={(e) => {
              // The username follows the email until it is typed by hand.
              if (!typedUsername) setUsername(e.target.value.split("@")[0].toLowerCase().replace(/[^a-z0-9_.-]/g, "").slice(0, 40));
            }} /></label>
            <label>Username<input name="username" required minLength={3} maxLength={40} pattern="[a-zA-Z0-9_.\-]+" value={username}
              onChange={(e) => { setUsername(e.target.value); setTypedUsername(true); }} /></label>
          </div>
          <label>Team
            <select name="team_id" defaultValue="">
              <option value="">No team</option>
              {directory.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
          {state.error && <p className="form-error" role="alert">{state.error}</p>}
          <div className="dialog-actions">
            <button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
            <button className="primary-button">{pending ? "Creating…" : "Create account and link"}</button>
          </div>
        </fieldset>
      </form>}
    </div>
  </dialog>;
}
