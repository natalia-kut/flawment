import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth/session";
import { safeReturnPath } from "@/lib/auth/return-path";
import { isValidEmail } from "@/lib/auth/email";
import AuthForm from "@/components/auth/auth-form";

export const metadata: Metadata = { title: "Sign in | Flawment" };

async function Login({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  // The page that sent the person here, to return to afterwards.
  const next = safeReturnPath((await searchParams).next);
  if (await currentUser()) redirect(next);
  // Whom to ask for a new password link. A shared address, set on purpose: the page is public.
  const contact = process.env.ADMIN_CONTACT_EMAIL?.trim().toLowerCase();
  return <AuthForm mode="login" next={next} contact={contact && isValidEmail(contact) ? contact : undefined} />;
}
export default function Page({ searchParams }: PageProps<"/login">) {
  return <Suspense fallback={<p>Loading sign in…</p>}><Login searchParams={searchParams} /></Suspense>;
}
