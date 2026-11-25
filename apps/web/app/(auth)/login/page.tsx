import { GoogleButton } from "@/components/auth-forms";

export const metadata = { title: "Sign in" };

export default function LoginPage() {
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
