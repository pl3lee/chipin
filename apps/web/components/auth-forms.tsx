"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ApiRequestError, apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Field, Input, Label } from "@/components/ui/input";

export type AuthMode = "simple" | "password";

function useAuthSubmit<T>(path: string, onDone: (data: T) => void) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(payload: unknown) {
    setPending(true);
    setError(null);
    try {
      const data = await apiClient<T>(path, { method: "POST", body: payload });
      onDone(data);
    } catch (err) {
      const message = err instanceof ApiRequestError ? err.message : "Something went wrong";
      setError(message);
      toast.error(message);
    } finally {
      setPending(false);
    }
  }

  return { submit, pending, error };
}

const USERNAME_PATTERN = /^[a-z0-9][a-z0-9_-]{2,29}$/i;

/** Testing mode: a username is the whole account. Unknown names are created on the spot. */
export function UsernameForm({ intent = "continue" }: { intent?: "continue" | "create" }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") ?? "/dashboard";
  const [created, setCreated] = useState<boolean | null>(null);
  const { submit, pending, error } = useAuthSubmit<{ user: { name: string; username?: string | null } }>(
    "/auth/simple",
    (data) => {
      setCreated(true);
      toast.success(`Signed in as ${data.user.username ?? data.user.name}`);
      router.push(next);
      router.refresh();
    },
  );

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const username = String(data.get("username") ?? "").trim().toLowerCase();
        if (!USERNAME_PATTERN.test(username)) {
          toast.error("Usernames are 3–30 characters: letters, numbers, dashes or underscores.");
          return;
        }
        void submit({ username });
      }}
    >
      <Field>
        <Label htmlFor="username">Username</Label>
        <Input
          id="username"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          minLength={3}
          maxLength={30}
          pattern="[A-Za-z0-9][A-Za-z0-9_\-]{2,29}"
          placeholder="maya"
          className="text-base"
        />
      </Field>
      <p className="text-[0.75rem] leading-relaxed text-muted">
        No password in testing mode. If this name is new, the account is created for you.
      </p>
      {error ? <p className="rounded-lg bg-coral-soft px-3 py-2 text-[0.75rem] text-coral">{error}</p> : null}
      <Button type="submit" className="w-full" loading={pending}>
        {intent === "create" ? "Create and continue" : "Continue"}
      </Button>
      <GoogleButton />
      {created === null ? null : (
        <p className="text-center text-[0.6875rem] text-muted">Switching accounts? Just type a different username.</p>
      )}
    </form>
  );
}

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") ?? "/dashboard";
  const { submit, pending, error } = useAuthSubmit<{ user: unknown }>("/auth/login", () => {
    router.push(next);
    router.refresh();
  });

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void submit({ email: data.get("email"), password: data.get("password") });
      }}
    >
      <Field>
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required placeholder="you@example.com" />
      </Field>
      <Field>
        <div className="flex items-center justify-between">
          <Label htmlFor="password">Password</Label>
          <Link href="/forgot-password" className="mb-1.5 text-[0.75rem] text-muted hover:text-ink">Forgot?</Link>
        </div>
        <Input id="password" name="password" type="password" autoComplete="current-password" required placeholder="••••••••" />
      </Field>
      {error ? <p className="rounded-lg bg-coral-soft px-3 py-2 text-[0.75rem] text-coral">{error}</p> : null}
      <Button type="submit" className="w-full" loading={pending}>Sign in</Button>
      <GoogleButton />
    </form>
  );
}

export function SignupForm() {
  const router = useRouter();
  const params = useSearchParams();
  const invite = params.get("invite") ?? undefined;
  const { submit, pending, error } = useAuthSubmit<{ user: unknown }>("/auth/register", () => {
    router.push(invite ? `/groups?invite=${encodeURIComponent(invite)}` : "/dashboard");
    router.refresh();
  });

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void submit({
          name: data.get("name"),
          email: data.get("email"),
          password: data.get("password"),
          inviteToken: invite,
        });
      }}
    >
      <Field>
        <Label htmlFor="name">Your name</Label>
        <Input id="name" name="name" autoComplete="name" required placeholder="Maya Chen" />
      </Field>
      <Field>
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required placeholder="you@example.com" />
      </Field>
      <Field>
        <Label htmlFor="password">Password</Label>
        <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={8} placeholder="At least 8 characters" />
      </Field>
      {error ? <p className="rounded-lg bg-coral-soft px-3 py-2 text-[0.75rem] text-coral">{error}</p> : null}
      <Button type="submit" className="w-full" loading={pending}>Create account</Button>
      <GoogleButton />
    </form>
  );
}

export function GoogleButton({ divider = true }: { divider?: boolean }) {
  return (
    <>
      {divider ? (
        <div className="my-5 flex items-center gap-3 text-[0.6875rem] uppercase tracking-[0.14em] text-muted">
          <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
        </div>
      ) : null}
      <a
        href="/api/auth/google/start"
        className="flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-line-strong bg-card text-[0.875rem] font-medium transition-colors hover:bg-paper-deep"
      >
        <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true">
          <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.5-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8Z" />
          <path fill="#34A853" d="M12 24c3.2 0 5.9-1.1 7.9-2.9l-3.9-3c-1.1.7-2.4 1.2-4 1.2-3.1 0-5.7-2.1-6.6-4.9H1.4v3.1A12 12 0 0 0 12 24Z" />
          <path fill="#FBBC05" d="M5.4 14.4a7.2 7.2 0 0 1 0-4.8V6.5H1.4a12 12 0 0 0 0 11l4-3.1Z" />
          <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A11.5 11.5 0 0 0 12 0 12 12 0 0 0 1.4 6.5l4 3.1C6.3 6.9 8.9 4.8 12 4.8Z" />
        </svg>
        Continue with Google
      </a>
    </>
  );
}

export function ForgotPasswordForm() {
  const [sent, setSent] = useState(false);
  const { submit, pending } = useAuthSubmit<{ ok: boolean }>("/auth/forgot-password", () => setSent(true));

  if (sent) {
    return (
      <div className="rounded-xl border border-green/25 bg-green-soft/50 p-4 text-[0.8125rem] text-green-deep">
        If that email has an account, a reset link is on its way.
      </div>
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void submit({ email: data.get("email") });
      }}
    >
      <Field>
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required placeholder="you@example.com" />
      </Field>
      <Button type="submit" className="w-full" loading={pending}>Send reset link</Button>
    </form>
  );
}

export function ResetPasswordForm() {
  const params = useSearchParams();
  const router = useRouter();
  const token = params.get("token") ?? "";
  const { submit, pending, error } = useAuthSubmit<{ ok: boolean }>("/auth/reset-password", () => {
    toast.success("Password updated. Sign in with the new one.");
    router.push("/login");
  });

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void submit({ token, password: data.get("password") });
      }}
    >
      <Field>
        <Label htmlFor="password">New password</Label>
        <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={8} />
      </Field>
      {error ? <p className="rounded-lg bg-coral-soft px-3 py-2 text-[0.75rem] text-coral">{error}</p> : null}
      <Button type="submit" className="w-full" loading={pending}>Update password</Button>
    </form>
  );
}

export function VerifyEmailPanel() {
  const params = useSearchParams();
  const token = params.get("token");
  const [state, setState] = useState<"idle" | "done" | "error">("idle");

  if (!token) return <p className="text-[0.8125rem] text-muted">This link is missing its token.</p>;

  if (state === "idle") {
    return (
      <Button
        onClick={async () => {
          try {
            await apiClient("/auth/verify-email", { method: "POST", body: { token } });
            setState("done");
          } catch {
            setState("error");
          }
        }}
      >
        Confirm my email
      </Button>
    );
  }

  return state === "done" ? (
    <p className="rounded-xl bg-green-soft px-3 py-2 text-[0.8125rem] text-green-deep">Email confirmed. You're all set.</p>
  ) : (
    <p className="rounded-xl bg-coral-soft px-3 py-2 text-[0.8125rem] text-coral">That link is invalid or expired.</p>
  );
}
