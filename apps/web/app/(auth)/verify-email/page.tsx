import { Suspense } from "react";
import { VerifyEmailPanel } from "@/components/auth-forms";

export const metadata = { title: "Confirm email" };

export default function VerifyEmailPage() {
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
