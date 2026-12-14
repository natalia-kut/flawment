"use client";

import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { changePasswordAction, endOtherSessionsAction, type PasswordState } from "@/lib/auth/actions";
import { OFFLINE, reach } from "@/components/ui/offline";
import { submitInPlace } from "@/components/ui/submit-in-place";

type Field = "current_password" | "new_password" | "confirm_password";
type Errors = Partial<Record<Field, string>>;

const MIN = 10, MAX = 128;

/** A field's problem in plain words: the server's rules, checked before it is asked. */
function fieldError(input: HTMLInputElement): string {
  const form = input.form!;
  const value = (name: Field) => (form.elements.namedItem(name) as HTMLInputElement).value;
  if (!input.value) return input.name === "current_password" ? "Enter your current password" : "This field is required";
  if (input.name === "new_password") {
    if (input.value.length < MIN) return `Use at least ${MIN} characters (${input.value.length} so far)`;
    if (input.value.length > MAX) return `Use at most ${MAX} characters`;
    if (input.value === value("current_password")) return "Choose a password different from the current one";
  }
  if (input.name === "confirm_password" && input.value !== value("new_password")) return "Passwords do not match";
  return "";
}

/** Which field a refusal from the server is about, so it shows there; anything else shows under the form. */
function fieldOf(message: string): Field | null {
  if (/current password is not correct/i.test(message)) return "current_password";
  if (/do not match/i.test(message)) return "confirm_password";
  if (/between \d+ and \d+|differs|different/i.test(message)) return "new_password";
  return null;
}

/**
 * Your password on My profile: change it (which signs you out on your other devices),
 * or only sign out elsewhere, for a lost phone or a shared computer.
 */
export default function PasswordCard() {
  const [changing, setChanging] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(async (previous: PasswordState, data: FormData) => {
    const result = await reach(() => changePasswordAction(previous, data), { error: OFFLINE });
    if (result.message) setChanging(false);
    return result;
  }, {});
  const [others, endOthers, ending] = useActionState(
    () => reach(() => endOtherSessionsAction(), { error: OFFLINE }), {} as PasswordState);
  // The newest of the two answers is the one shown.
  const [latest, setLatest] = useState<"change" | "others">("change");
  const shown = latest === "change" ? state : others;
  const serverField = state.error ? fieldOf(state.error) : null;

  // The field the server refused gets the focus, its text selected: typing replaces it.
  useEffect(() => {
    const field = serverField && formRef.current?.elements.namedItem(serverField);
    if (field instanceof HTMLInputElement) field.select();
  }, [state, serverField]);

  // On blur: show the field's problem. While typing: only update a problem that
  // is already shown, so nobody is told off mid-word.
  function check(input: HTMLInputElement, live: boolean) {
    setErrors((current) => {
      const next = { ...current };
      const update = (field: HTMLInputElement) => {
        const name = field.name as Field;
        if (live && !(name in current)) return;
        const message = fieldError(field);
        if (message) next[name] = message; else delete next[name];
      };
      update(input);
      // The new password can fix or break the confirmation, and the current one can match the new.
      for (const other of ["new_password", "confirm_password"] as const) {
        const field = input.form?.elements.namedItem(other);
        if (other !== input.name && field instanceof HTMLInputElement && field.value && other in current) update(field);
      }
      return next;
    });
  }

  function validateAll(event: FormEvent<HTMLFormElement>) {
    const inputs = [...event.currentTarget.querySelectorAll<HTMLInputElement>("input[type=password]")];
    const found: Errors = {};
    for (const input of inputs) {
      const message = fieldError(input);
      if (message) found[input.name as Field] = message;
    }
    setErrors(found);
    const first = inputs.find((input) => found[input.name as Field]);
    if (first) { event.preventDefault(); first.focus(); }
  }

  function close() {
    setChanging(false);
    setErrors({});
  }

  // A field's own message first; then the server's, when it is about that field.
  const errorFor = (name: Field) => errors[name] ?? (serverField === name && !pending ? state.error : undefined);
  const field = (name: Field, label: string, autoComplete: string, extra: { autoFocus?: boolean } = {}) => {
    const error = errorFor(name);
    return <label className={error ? "invalid" : undefined}>{label}
      <input name={name} type="password" autoComplete={autoComplete} required minLength={name === "current_password" ? undefined : MIN} maxLength={MAX} {...extra}
        aria-invalid={error ? true : undefined} aria-describedby={error ? `${name}-error` : undefined}
        onBlur={(e) => check(e.currentTarget, false)} onChange={(e) => check(e.currentTarget, true)} />
      {error && <span id={`${name}-error`} className="field-error">{error}</span>}
    </label>;
  };

  return <section className="workspace-card profile-mini-card password-card" aria-labelledby="password-title">
    <div className="profile-card-head">
      <h2 id="password-title">Password</h2>
      {!changing && <button type="button" className="inline-link text-button" onClick={() => { setChanging(true); setLatest("change"); }}>Change password</button>}
    </div>
    {/* noValidate: the messages under the fields replace the browser's bubbles; the same rules still apply. */}
    {changing ? <form ref={formRef} action={action} onSubmit={submitInPlace(action, validateAll)} noValidate className="workspace-form password-form">
      <fieldset disabled={pending}>
        {field("current_password", "Current password", "current-password", { autoFocus: true })}
        {field("new_password", "New password", "new-password")}
        {field("confirm_password", "Repeat new password", "new-password")}
        <p className="muted-value">{MIN} to {MAX} characters. Your other devices are signed out when it changes.</p>
        <div className="password-actions">
          <button type="button" className="secondary-button" onClick={close}>Cancel</button>
          <button className="primary-button">{pending ? "Saving…" : "Change password"}</button>
        </div>
      </fieldset>
      {state.error && !serverField && <p className="form-error" role="alert">{state.error}</p>}
    </form> : <>
      <p>Signed in somewhere you no longer use?{" "}
        <button type="button" className="inline-link text-button" disabled={ending}
          onClick={() => { setLatest("others"); startTransition(() => endOthers()); }}>{ending ? "Signing out…" : "Sign out other devices"}</button></p>
      {shown.message && <p className="password-done" role="status">{shown.message}</p>}
      {latest === "others" && others.error && <p className="form-error" role="alert">{others.error}</p>}
    </>}
  </section>;
}
