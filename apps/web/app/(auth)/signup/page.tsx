import Link from "next/link";
import { Suspense } from "react";
import { SignupForm } from "@/components/auth-forms";

export const metadata = { title: "Create account" };

export default function SignupPage() {
  return (
    <div className="animate-rise">
      <p className="text-[0.6875rem] uppercase tracking-[0.16em] text-muted">Two minutes, then done</p>
      <h1 className="mt-1 font-display text-4xl">Create your account</h1>
      <p className="mt-2 text-[0.8125rem] text-muted">Free for the everyday splitting. Pro when you need the whole picture.</p>
      <div className="mt-8">
        <Suspense>
          <SignupForm />
        </Suspense>
      </div>
      <p className="mt-6 text-center text-[0.8125rem] text-muted">
        Already splitting? <Link href="/login" className="font-medium text-green hover:underline">Sign in</Link>
      </p>
    </div>
  );
}
