import { Suspense } from "react";
import { redirect } from "next/navigation";
import { authMode } from "@chipin/core/identity";
import { ResetPasswordForm } from "@/components/auth-forms";

// Auth screens read AUTH_MODE at request time; prerendering them bakes one mode into the build.
export const dynamic = "force-dynamic";

export const metadata = { title: "Choose a new password" };

export default function ResetPasswordPage() {
  if (authMode() === "google") redirect("/login");
  return (
    <div className="animate-rise">
      <h1 className="font-display text-4xl">Choose a new password</h1>
      <div className="mt-8">
        <Suspense><ResetPasswordForm /></Suspense>
      </div>
    </div>
  );
}
