import Link from "next/link";
import { Suspense } from "react";
import { LoginForm } from "@/components/auth-forms";

export const metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <div className="animate-rise">
      <p className="text-[0.6875rem] uppercase tracking-[0.16em] text-muted">Welcome back</p>
      <h1 className="mt-1 font-display text-4xl">Sign in</h1>
      <p className="mt-2 text-[0.8125rem] text-muted">Pick up where the group left off.</p>
      <div className="mt-8">
        <Suspense>
          <LoginForm />
        </Suspense>
      </div>
      <p className="mt-6 text-center text-[0.8125rem] text-muted">
        New here? <Link href="/signup" className="font-medium text-green hover:underline">Create an account</Link>
      </p>
    </div>
  );
}
