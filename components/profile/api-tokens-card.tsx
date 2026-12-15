"use client";

import { startTransition, useActionState, useState } from "react";
import { createApiTokenAction, deleteApiTokenAction, type ApiTokenState } from "@/lib/auth/actions";
import { calendarFeedUrl, claudeCodeCommand, MAX_TOKEN_NAME, mcpUrl, scopeLabels, TOKEN_LIFETIMES, type ApiTokenSummary } from "@/lib/auth/api-token-limits";
import { useConfirm } from "@/components/ui/confirm";
import { OFFLINE, reach } from "@/components/ui/offline";
import { submitInPlace } from "@/components/ui/submit-in-place";
import { formatShortDay, workspaceDay } from "@/lib/time-off/dates";

const uses = {
  MCP_READ: { label: "AI assistant (MCP)", name: "Claude on my laptop", help: "For Claude, Cursor or VS Code. It reads your projects, tasks and documents." },
  CALENDAR: { label: "Calendar feed", name: "Google Calendar", help: "A link for Google, Outlook or Apple Calendar: your deadlines, project ends and time off." },
} as const;

function describeScopes(scopes: readonly string[]) {
  if (scopes.includes("CALENDAR")) return "Calendar feed";
  return scopes.includes("MCP_WRITE") ? "AI assistant: reads and makes changes" : "AI assistant: reads only";
}

const checkIcon = <svg className="event-check" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;

const day = (iso: string) => formatShortDay(workspaceDay(new Date(iso)));

/**
 * Access tokens on My profile: for an AI assistant (MCP) or a calendar app to act
 * as you. A new token is shown once, right after it is made.
 */
export default function ApiTokensCard({ tokens }: { tokens: ApiTokenSummary[] }) {
  const [creating, setCreating] = useState(false);
  const [use, setUse] = useState<keyof typeof uses>("MCP_READ");
  const [changes, setChanges] = useState(false);
  const [state, action, pending] = useActionState(async (previous: ApiTokenState, data: FormData) => {
    const result = await reach(() => createApiTokenAction(previous, data), { error: OFFLINE });
    if (result.token) setCreating(false);
    return result;
  }, {});
  const [revokeError, setRevokeError] = useState("");
  const [copied, setCopied] = useState(false);
  const ask = useConfirm();

  async function revoke(token: ApiTokenSummary) {
    if (!await ask({ title: `Revoke “${token.name}”?`, message: "Anything using this token stops working at once.", confirm: "Revoke" })) return;
    setRevokeError("");
    startTransition(async () => {
      const result = await reach(() => deleteApiTokenAction(token.id), { error: OFFLINE });
      if (result.error) setRevokeError(result.error);
    });
  }

  // Only after a token was made in this browser, so window is there.
  const origin = state.token ? window.location.origin : "";
  const shown = state.token && (state.calendar ? calendarFeedUrl(origin, state.token) : claudeCodeCommand(origin, state.token));

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return <section className="workspace-card profile-mini-card api-tokens-card" aria-labelledby="api-tokens-title">
    <div className="profile-card-head">
      <h2 id="api-tokens-title">Access tokens</h2>
      {!creating && <button type="button" className="inline-link text-button" onClick={() => { setCreating(true); setCopied(false); setUse("MCP_READ"); setChanges(false); }}>New token</button>}
    </div>

    {shown && !creating && <div className="api-token-new" role="status">
      <p>{state.calendar
        ? "Copy your calendar link now: it will not be shown again. In your calendar app, add a calendar from a URL and paste it."
        : "Copy this now: the token in it will not be shown again. In a terminal, it adds Flawment to Claude Code."}</p>
      <div className="api-token-value">
        <code>{shown}</code>
        <button type="button" className="secondary-button" onClick={() => copy(shown)}>{copied ? "Copied" : "Copy"}</button>
      </div>
      {!state.calendar && <p className="muted-value api-token-warning">
        Other MCP clients (Cursor, VS Code) need the address <code>{mcpUrl(origin)}</code> and the header <code>Authorization: Bearer</code> with the token.
      </p>}
      {/* Google and Outlook on the web fetch the feed from their own servers, which cannot reach this computer. */}
      {state.calendar && /^(localhost|127\.|\[::1\])/.test(window.location.hostname) && <p className="muted-value api-token-warning">
        This link points to this computer, so online calendars such as Google Calendar cannot reach it. Use a calendar app on this computer, or a deployed Flawment.
      </p>}
    </div>}

    {creating ? <form action={action} onSubmit={submitInPlace(action)} className="workspace-form api-token-form">
      <fieldset disabled={pending}>
        <label>Name<input name="name" required maxLength={MAX_TOKEN_NAME} placeholder={uses[use].name} autoFocus /></label>
        <fieldset className="event-chips">
          <legend>Used for</legend>
          <div>
            {(Object.keys(uses) as (keyof typeof uses)[]).map((scope) => <label key={scope} className="event-chip">
              <input type="radio" name="scopes" value={scope} checked={use === scope} onChange={() => setUse(scope)} />
              {checkIcon}{uses[scope].label}
            </label>)}
          </div>
        </fieldset>
        {use === "MCP_READ" && <fieldset className="event-chips">
          <legend>Allowed to</legend>
          <div>
            {/* Reading comes with every assistant token, so it is shown on and cannot be turned off. */}
            <label className="event-chip"><input type="checkbox" checked disabled />{checkIcon}{scopeLabels.MCP_READ}</label>
            <label className="event-chip"><input type="checkbox" name="scopes" value="MCP_WRITE" checked={changes} onChange={(e) => setChanges(e.currentTarget.checked)} />{checkIcon}{scopeLabels.MCP_WRITE}</label>
          </div>
        </fieldset>}
        <p className="muted-value">
          {uses[use].help}
          {use === "MCP_READ" && changes && " It can also add, edit and delete tasks, comment, change the projects you manage, record your time off, save templates and send emails as you, with your permissions. Keep your assistant asking you before each change."}
        </p>
        <label>Expires after
          <select name="days" defaultValue="90">
            {TOKEN_LIFETIMES.map((days) => <option key={days} value={days}>{days} days</option>)}
          </select>
        </label>
        <p className="muted-value">The token can see everything you can see. Changing your password revokes all your tokens.</p>
        <div className="password-actions">
          <button type="button" className="secondary-button" onClick={() => setCreating(false)}>Cancel</button>
          <button className="primary-button">{pending ? "Creating…" : "Create token"}</button>
        </div>
      </fieldset>
      {state.error && <p className="form-error" role="alert">{state.error}</p>}
    </form> : tokens.length === 0
      ? <p>Let an AI assistant or a calendar app use Flawment as you.</p>
      : <ul className="api-token-list">
        {tokens.map((token) => <li key={token.id}>
          <div>
            <strong>{token.name}</strong> <code>{token.prefix}…</code>
            <small>
              {describeScopes(token.scopes)}
              {" · "}{new Date(token.expiresAt) <= new Date() ? "Expired" : `Expires ${day(token.expiresAt)}`}
              {" · "}{token.lastUsedAt ? `Last used ${day(token.lastUsedAt)}` : "Never used"}
            </small>
          </div>
          <button type="button" className="inline-link text-button danger-text" onClick={() => revoke(token)}>Revoke</button>
        </li>)}
      </ul>}
    {revokeError && <p className="form-error" role="alert">{revokeError}</p>}
  </section>;
}
