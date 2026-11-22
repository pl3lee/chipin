import { Suspense } from "react";
import { ResetPasswordForm } from "@/components/auth-forms";

export const metadata = { title: "Choose a new password" };

export default function ResetPasswordPage() {
  return (
    <div className="animate-rise">
      <h1 className="font-display text-4xl">Choose a new password</h1>
      <div className="mt-8">
        <Suspense><ResetPasswordForm /></Suspense>
      </div>
    </div>
  );
}
