import { Suspense } from "react";
import { redirect } from "next/navigation";
import { authMode } from "@chipin/core/identity";
import { ForgotPasswordForm } from "@/components/auth-forms";

// Auth screens read AUTH_MODE at request time; prerendering them bakes one mode into the build.
export const dynamic = "force-dynamic";

export const metadata = { title: "Reset password" };

export default function ForgotPasswordPage() {
  if (authMode() === "google") redirect("/login");
  return (
    <div className="animate-rise">
      <h1 className="font-display text-4xl">Forgot password</h1>
      <p className="mt-2 text-[0.8125rem] text-muted">We'll email you a link to choose a new one.</p>
      <div className="mt-8">
        <Suspense><ForgotPasswordForm /></Suspense>
      </div>
    </div>
  );
}
