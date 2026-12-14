import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { findPasswordLink } from "@/lib/auth/password-links";
import SetPasswordForm from "@/components/auth/set-password-form";
import styles from "@/components/auth/auth-form.module.css";

export const metadata: Metadata = { title: "Set your password | Flawment", referrer: "no-referrer" };

/** Opened from a one-time link a super admin made: an invitation to a new account, or a password reset. */
async function SetPassword({ searchParams }: Pick<PageProps<"/set-password">, "searchParams">) {
  const token = (await searchParams).token;
  const link = await findPasswordLink(token);
  if (!link) return <main className={styles.page}>
    <div className={styles.backdrop} aria-hidden="true">flawment<span>.</span></div>
    <section className={styles.card}>
      <Link className={styles.brand} href="/">flawment<span>.</span></Link>
      <h1>This link no longer works</h1>
      <p className={styles.lead}>It has expired or was already used. Ask an administrator for a new one.</p>
      <p className={styles.switch}><Link href="/login">Go to sign in</Link></p>
    </section>
  </main>;
  return <SetPasswordForm token={token as string} {...link} />;
}
export default function Page({ searchParams }: PageProps<"/set-password">) {
  return <Suspense fallback={<p>Loading…</p>}><SetPassword searchParams={searchParams} /></Suspense>;
}
