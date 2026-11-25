import { Suspense } from "react";
import { redirect } from "next/navigation";
import { authMode } from "@chipin/core/identity";
import { VerifyEmailPanel } from "@/components/auth-forms";

// Auth screens read AUTH_MODE at request time; prerendering them bakes one mode into the build.
export const dynamic = "force-dynamic";

export const metadata = { title: "Confirm email" };

export default function VerifyEmailPage() {
  if (authMode() === "google") redirect("/login");
  return (
    <div className="animate-rise">
      <h1 className="font-display text-4xl">Confirm your email</h1>
      <p className="mt-2 text-[0.8125rem] text-muted">One tap and reminders, invites, and digests start working.</p>
      <div className="mt-8">
        <Suspense><VerifyEmailPanel /></Suspense>
      </div>
    </div>
  );
}
