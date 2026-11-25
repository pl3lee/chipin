import Link from "next/link";
import { Suspense } from "react";
import { authMode } from "@chipin/core/identity";
import { GoogleButton, LoginForm, UsernameForm } from "@/components/auth-forms";

// Auth screens read AUTH_MODE at request time; prerendering them bakes one mode into the build.
export const dynamic = "force-dynamic";

export const metadata = { title: "Sign in" };

export default function LoginPage() {
  const mode = authMode();

  if (mode === "google") {
    return (
      <div className="animate-rise">
        <p className="text-[0.6875rem] uppercase tracking-[0.16em] text-muted">Welcome back</p>
        <h1 className="mt-1 font-display text-4xl">Sign in</h1>
        <p className="mt-2 text-[0.8125rem] text-muted">
          One tap. Your groups, balances and agent connections follow your Google account.
        </p>
        <div className="mt-8">
          <GoogleButton divider={false} />
        </div>
        <p className="mt-6 text-center text-[0.8125rem] text-muted">
          New here? The first sign-in creates your account.
        </p>
      </div>
    );
  }

  const simple = mode === "simple";
  return (
    <div className="animate-rise">
      <p className="text-[0.6875rem] uppercase tracking-[0.16em] text-muted">
        {simple ? "Testing mode" : "Welcome back"}
      </p>
      <h1 className="mt-1 font-display text-4xl">{simple ? "Pick a username" : "Sign in"}</h1>
      <p className="mt-2 text-[0.8125rem] text-muted">
        {simple
          ? "No password, no email — type a name and you're in. New names create a new account."
          : "Pick up where the group left off."}
      </p>
      <div className="mt-8">
        <Suspense>{simple ? <UsernameForm /> : <LoginForm />}</Suspense>
      </div>
      <p className="mt-6 text-center text-[0.8125rem] text-muted">
        {simple ? (
          <>Same box for new and returning people — it just works.</>
        ) : (
          <>New here? <Link href="/signup" className="font-medium text-green hover:underline">Create an account</Link></>
        )}
      </p>
    </div>
  );
}
