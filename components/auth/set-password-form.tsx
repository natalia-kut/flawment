"use client";

import Link from "next/link";
import { useActionState, useEffect } from "react";
import { setPasswordAction } from "@/lib/auth/actions";
import { submitInPlace } from "@/components/ui/submit-in-place";
import { SESSION_KEY } from "@/components/shell/session-watch";
import styles from "./auth-form.module.css";

/** Choosing a password from a one-time link: the first one for an invited account, or a new one after a reset. */
export default function SetPasswordForm({ token, kind, first_name, email, username }: {
  token: string; kind: "INVITE" | "RESET"; first_name: string; email: string; username: string;
}) {
  const [state, action, pending] = useActionState(setPasswordAction, {});
  const invite = kind === "INVITE";
  // Tells workspace tabs still open in this browser that this one signs in anew.
  useEffect(() => { localStorage.setItem(SESSION_KEY, ""); }, []);
  return <main className={styles.page}>
    <div className={styles.backdrop} aria-hidden="true">flawment<span>.</span></div>
    <section className={styles.card}>
      <Link className={styles.brand} href="/">flawment<span>.</span></Link>
      <h1>{invite ? `Welcome, ${first_name}` : "Choose a new password"}</h1>
      <p className={styles.lead}>{invite
        ? "An administrator created your Flawment account. Choose a password to sign in."
        : "An administrator sent you this link to reset your password. It works once."}</p>
      <form action={action} onSubmit={submitInPlace(action)} className={"workspace-form " + styles.form}>
        <input type="hidden" name="token" value={token} />
        {/* For password managers: the account the new password belongs to. */}
        <label>Email<input type="email" name="email" value={email} autoComplete="username" readOnly /></label>
        {invite && <p className="muted-value">Your username is <strong>@{username}</strong>.</p>}
        <label>{invite ? "Password" : "New password"}<input name="password" type="password" autoComplete="new-password" placeholder="At least 10 characters" required minLength={10} maxLength={128} autoFocus /></label>
        <label>Confirm password<input name="confirm_password" type="password" autoComplete="new-password" required minLength={10} maxLength={128} /></label>
        {state.error && <p className="form-error" role="alert">{state.error}</p>}
        <button className={"primary-button " + styles.submit} disabled={pending}>{pending ? "Please wait…" : invite ? "Set password and sign in" : "Change password and sign in"}</button>
      </form>
      {!invite && <p className={styles.switch}>Remembered it? <Link href="/login">Sign in</Link></p>}
    </section>
  </main>;
}
