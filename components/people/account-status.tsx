"use client";

import { startTransition, useState } from "react";
import { deactivateAction, reactivateAction } from "@/lib/people/actions";
import type { PeopleDirectory } from "@/lib/people/data";
import { useConfirm } from "@/components/ui/confirm";
import { OFFLINE, reach } from "@/components/ui/offline";
import { formatShortDay, workspaceDay } from "@/lib/time-off/dates";
import UserAvatar from "./user-avatar";
import styles from "./people-view.module.css";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** In the edit dialog: deactivating the account instead of deleting it. */
export function DeactivateControl({ userId, name, onDeactivated }: {
  userId: number; name: string;
  /** After it worked, with how many open tasks became unassigned. */
  onDeactivated: (unassigned: number) => void;
}) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const ask = useConfirm();
  async function deactivate() {
    if (!await ask({
      title: `Deactivate ${name}'s account?`,
      message: "They are signed out at once and can no longer sign in. Their open tasks become unassigned and they no longer lead their team. Their comments, files and projects stay. You can reactivate the account later.",
      confirm: "Deactivate",
    })) return;
    setPending(true);
    setError("");
    startTransition(async () => {
      const result = await reach(() => deactivateAction(userId), { error: OFFLINE });
      setPending(false);
      if (result.error) setError(result.error); else onDeactivated(result.unassigned ?? 0);
    });
  }
  return <section className="password-link-control">
    <h3>Account</h3>
    <p className="field-help">Someone who left? Deactivate the account instead of deleting it, so their work keeps its author.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <button type="button" className="secondary-button danger-text" disabled={pending} onClick={deactivate}>{pending ? "Deactivating…" : "Deactivate account"}</button>
  </section>;
}

/** The message on the People page after a deactivation. */
export function deactivatedNotice(name: string, unassigned: number) {
  return `${name}'s account was deactivated.` + (unassigned ? ` ${plural(unassigned, "open task")} ${unassigned === 1 ? "is" : "are"} now unassigned.` : "");
}

/** Accounts a super admin deactivated, each with a way back. */
export function DeactivatedPeople({ people }: { people: PeopleDirectory["deactivated"] }) {
  const [error, setError] = useState("");
  const [pendingId, setPendingId] = useState<number | null>(null);
  if (people.length === 0) return null;
  function reactivate(id: number) {
    setPendingId(id);
    setError("");
    startTransition(async () => {
      const result = await reach(() => reactivateAction(id), { error: OFFLINE });
      setPendingId(null);
      if (result.error) setError(result.error);
    });
  }
  return <details className={"workspace-card people-table-card " + styles.collapsible}>
    <summary><h2>Deactivated <span className="role-badge">{people.length}</span></h2></summary>
    <p className="field-help">They cannot sign in. Reactivated, they sign in with their old password; their tasks stay with whoever took them.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <table className={"people-table " + styles.table}>
      <thead><tr><th scope="col">Person</th><th scope="col">Deactivated</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
      <tbody>{people.map((person) => <tr key={person.id}>
        <td><div className="member-identity"><UserAvatar id={person.id} firstName={person.first_name} lastName={person.last_name} photoVersion={person.photoVersion} size={36} deactivated />
          <div><strong>{person.first_name} {person.last_name}</strong><small>{person.email}</small></div></div></td>
        <td>{person.deactivatedAt ? formatShortDay(workspaceDay(new Date(person.deactivatedAt))) : <span className="muted-value">Unknown</span>}</td>
        <td><button type="button" className="secondary-button" disabled={pendingId === person.id} onClick={() => reactivate(person.id)}>
          {pendingId === person.id ? "Reactivating…" : "Reactivate"}</button></td>
      </tr>)}</tbody>
    </table>
  </details>;
}
