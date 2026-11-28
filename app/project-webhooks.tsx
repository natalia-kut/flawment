"use client";

import { startTransition, useActionState, useCallback, useEffect, useState } from "react";
import { createWebhookAction, deleteWebhookAction, listWebhooksAction, testWebhookAction, updateWebhookEventsAction, type WebhookState } from "@/lib/webhooks/actions";
import {
  DEFAULT_WEBHOOK_EVENTS, MAX_WEBHOOK_NAME, MAX_WEBHOOKS, webhookEventLabels, webhookEvents, webhookKind, webhookKindLabels, type WebhookSummary,
} from "@/lib/webhooks/limits";
import { ChannelIcon } from "@/components/ui/channel-icons";
import { useConfirm } from "@/components/ui/confirm";
import { OFFLINE, reach } from "@/components/ui/offline";
import { submitInPlace } from "@/components/ui/submit-in-place";
import { formatShortDay, workspaceToday } from "@/lib/time-off/dates";

const day = (iso: string) => formatShortDay(workspaceToday(new Date(iso)));

/** Where to get a webhook address in each service. */
const howTo = {
  SLACK: "Create a Slack app with Incoming Webhooks, add it to a channel, and copy the webhook URL.",
  DISCORD: "In the channel's settings, open Integrations, then Webhooks, create one and copy its URL.",
} as const;

/** The events as toggle chips: a checkbox each, so forms and keyboards work as usual. */
function EventChips({ chosen, onChange, disabled }: { chosen: readonly string[]; onChange?: (events: string[]) => void; disabled?: boolean }) {
  return <fieldset className="event-chips" disabled={disabled}>
    <legend>Post when</legend>
    <div>
      {webhookEvents.map((event) => <label key={event} className="event-chip">
        <input type="checkbox" name="events" value={event} defaultChecked={chosen.includes(event)}
          onChange={onChange && ((e) => {
            const boxes = e.currentTarget.closest("fieldset")?.querySelectorAll<HTMLInputElement>("input[name=events]:checked") ?? [];
            onChange([...boxes].map((box) => box.value));
          })} />
        <svg className="event-check" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
        {webhookEventLabels[event]}
      </label>)}
    </div>
  </fieldset>;
}

function DeliveryStatus({ last }: { last: WebhookSummary["lastDelivery"] }) {
  if (!last) return <span className="delivery-status idle">Nothing sent yet</span>;
  if (last.ok) return <span className="delivery-status ok">Delivered {day(last.at)}</span>;
  return <span className="delivery-status failed" title={`${last.error ?? "No answer"}. Tried again each morning.`}>Failed: {last.error ?? "no answer"}</span>;
}

/**
 * The project's Slack and Discord channels: who hears what. Messages carry task
 * names, statuses and links, never comments or anyone's reason for being away.
 */
export default function ProjectWebhooks({ projectId }: { projectId: number }) {
  const [hooks, setHooks] = useState<WebhookSummary[] | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [adding, setAdding] = useState(false);
  const [url, setUrl] = useState("");
  const ask = useConfirm();

  // The state is set once the answer arrives, never while an effect runs.
  const load = useCallback(() => reach(() => listWebhooksAction(projectId), { error: OFFLINE }).then((result) => {
    if (result.webhooks) setHooks(result.webhooks);
    setError(result.error ?? "");
  }), [projectId]);
  useEffect(() => { void load(); }, [load]);

  const [state, action, pending] = useActionState(async (previous: WebhookState, data: FormData) => {
    const result = await reach(() => createWebhookAction(previous, data), { error: OFFLINE });
    if (result.saved) { setAdding(false); setUrl(""); setNote("Channel connected. Send a test message to check it."); await load(); }
    return result;
  }, {});

  function run(call: () => Promise<{ error?: string; ok?: boolean; saved?: boolean }>, done: string) {
    setNote(""); setError("");
    startTransition(async () => {
      const result = await reach(call, { error: OFFLINE });
      if (result.error) setError(result.error); else setNote(done);
      await load();
    });
  }

  async function remove(hook: WebhookSummary) {
    if (!await ask({ title: `Disconnect ${hook.name}?`, message: "The channel stops hearing about this project. Messages not yet sent are dropped.", confirm: "Disconnect" })) return;
    run(() => deleteWebhookAction(hook.id), `${hook.name} disconnected.`);
  }

  function saveEvents(hook: WebhookSummary, events: string[]) {
    if (events.length === 0) { setError("Keep at least one event, or disconnect the channel."); void load(); return; }
    const data = new FormData();
    data.set("webhook_id", String(hook.id));
    for (const event of events) data.append("events", event);
    run(() => updateWebhookEventsAction(data), `Saved what ${hook.name} hears about.`);
  }

  const kind = webhookKind(url.trim());
  const canAdd = hooks !== null && hooks.length < MAX_WEBHOOKS;

  return <section className="workspace-card project-webhooks" aria-labelledby="webhooks-heading">
    <div className="section-heading">
      <h2 id="webhooks-heading">Slack and Discord</h2>
      {!adding && canAdd && hooks.length > 0 && <button className="primary-button" onClick={() => { setAdding(true); setNote(""); }}><span aria-hidden="true">+</span> Connect a channel</button>}
    </div>
    <p className="webhooks-intro">Post this project&apos;s news to a team channel: task names, statuses and links. Comments and time off are never posted. Anyone in the channel can read it, even if they are not on the project.</p>

    {adding && <form action={action} onSubmit={submitInPlace(action)} className="workspace-form webhook-form">
      <input type="hidden" name="project_id" value={projectId} />
      <fieldset disabled={pending}>
        <div className="webhook-form-row">
          <label>Channel name<input name="name" required maxLength={MAX_WEBHOOK_NAME} placeholder="#design" autoFocus /></label>
          <label className="webhook-url">Webhook address
            <span className="webhook-url-field">
              {kind ? <ChannelIcon kind={kind} size={28} /> : <span className="channel-icon empty" aria-hidden="true" />}
              <input name="url" required type="url" value={url} onChange={(e) => setUrl(e.currentTarget.value)}
                placeholder="https://hooks.slack.com/… or https://discord.com/api/webhooks/…" autoComplete="off" spellCheck={false} />
            </span>
          </label>
        </div>
        <p className="muted-value">{kind ? `${webhookKindLabels[kind]} webhook. ` : ""}The address works like a password: anyone with it can post to the channel.</p>
        <EventChips chosen={DEFAULT_WEBHOOK_EVENTS} />
        <div className="password-actions">
          <button type="button" className="secondary-button" onClick={() => setAdding(false)}>Cancel</button>
          <button className="primary-button">{pending ? "Connecting…" : "Connect"}</button>
        </div>
      </fieldset>
      {state.error && <p className="form-error" role="alert">{state.error}</p>}
    </form>}

    {note && <p className="password-done" role="status">{note}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {hooks === null && !error && <p className="muted-value">Loading channels…</p>}

    {/* Nothing connected yet: what each service needs, and one way in. */}
    {hooks?.length === 0 && !adding && <div className="webhook-empty">
      {(["SLACK", "DISCORD"] as const).map((service) => <div key={service} className="webhook-service">
        <ChannelIcon kind={service} size={44} />
        <div><strong>{webhookKindLabels[service]}</strong><p>{howTo[service]}</p></div>
      </div>)}
      <button className="primary-button" onClick={() => { setAdding(true); setNote(""); }}><span aria-hidden="true">+</span> Connect a channel</button>
    </div>}

    {hooks && hooks.length > 0 && <ul className="webhook-list">
      {hooks.map((hook) => <li key={hook.id}>
        <div className="webhook-head">
          <ChannelIcon kind={hook.kind} />
          <div className="webhook-title">
            <strong>{hook.name}</strong>
            <span>{webhookKindLabels[hook.kind]} <span className="webhook-url-end">{hook.urlEnd}</span></span>
          </div>
          <DeliveryStatus last={hook.lastDelivery} />
          <div className="webhook-actions">
            <button type="button" className="secondary-button" onClick={() => run(() => testWebhookAction(hook.id), `Test message sent to ${hook.name}.`)}>Send test</button>
            <button type="button" className="text-button danger" onClick={() => remove(hook)}>Disconnect</button>
          </div>
        </div>
        {/* Keyed by what is saved, so a refused change shows the saved choice again. */}
        <EventChips key={hook.events.join()} chosen={hook.events} onChange={(events) => saveEvents(hook, events)} />
      </li>)}
    </ul>}
  </section>;
}
