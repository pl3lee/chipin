import Link from "next/link";
import { Suspense } from "react";
import { authMode } from "@chipin/core/identity";
import { GoogleButton, SignupForm, UsernameForm } from "@/components/auth-forms";

// Auth screens read AUTH_MODE at request time; prerendering them bakes one mode into the build.
export const dynamic = "force-dynamic";

export const metadata = { title: "Create account" };

export default function SignupPage() {
  const mode = authMode();

  if (mode === "google") {
    return (
      <div className="animate-rise">
        <p className="text-[0.6875rem] uppercase tracking-[0.16em] text-muted">Create account</p>
        <h1 className="mt-1 font-display text-4xl">Start splitting</h1>
        <p className="mt-2 text-[0.8125rem] text-muted">
          Continue with Google and your account is ready. No forms, no passwords.
        </p>
        <div className="mt-8">
          <GoogleButton divider={false} />
        </div>
        <p className="mt-6 text-center text-[0.8125rem] text-muted">
          Already splitting? <Link href="/login" className="font-medium text-green hover:underline">Sign in</Link>
        </p>
      </div>
    );
  }

  const simple = mode === "simple";
  return (
    <div className="animate-rise">
      <p className="text-[0.6875rem] uppercase tracking-[0.16em] text-muted">
        {simple ? "Testing mode" : "Two minutes, then done"}
      </p>
      <h1 className="mt-1 font-display text-4xl">{simple ? "Create a username" : "Create your account"}</h1>
      <p className="mt-2 text-[0.8125rem] text-muted">
        {simple
          ? "An account is just a name while we're testing. Pick one and start splitting."
          : "Free for the everyday splitting. Pro when you need the whole picture."}
      </p>
      <div className="mt-8">
        <Suspense>{simple ? <UsernameForm intent="create" /> : <SignupForm />}</Suspense>
      </div>
      <p className="mt-6 text-center text-[0.8125rem] text-muted">
        {simple ? (
          <>Already have a name? <Link href="/login" className="font-medium text-green hover:underline">Sign in</Link></>
        ) : (
          <>Already splitting? <Link href="/login" className="font-medium text-green hover:underline">Sign in</Link></>
        )}
      </p>
    </div>
  );
}
