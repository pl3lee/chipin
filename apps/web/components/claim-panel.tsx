"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Bot, ShieldCheck } from "lucide-react";
import type { AgentClaimViewDTO } from "@chipin/contracts";
import { apiClient, ApiRequestError } from "@/lib/api-client";
import { Logo } from "@/components/brand";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Label } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

export function ClaimPanel() {
  const params = useSearchParams();
  const attemptToken = params.get("claim_attempt_token") ?? "";
  const [view, setView] = useState<AgentClaimViewDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!attemptToken) return;
    apiClient<AgentClaimViewDTO>(`/agents/claims/${encodeURIComponent(attemptToken)}`)
      .then(setView)
      .catch((err) => setError(err instanceof ApiRequestError ? err.message : "Unknown claim"));
  }, [attemptToken]);

  return (
    <Card className="w-full max-w-md p-6">
      <div className="flex items-center justify-between">
        <Logo size={24} />
        <Badge tone="outline">agent claim</Badge>
      </div>
      <h1 className="mt-6 font-display text-3xl">Connect an agent</h1>
      <p className="mt-1 text-[0.8125rem] text-muted">
        An agent is asking to act on your ChipIn account. Confirm the code it showed you to finish.
      </p>

      {error ? <p className="mt-4 rounded-lg bg-coral-soft px-3 py-2 text-[0.75rem] text-coral">{error}</p> : null}

      <div className="mt-5 space-y-2 rounded-xl border border-line bg-paper/50 p-4 text-[0.8125rem]">
        <div className="flex items-center gap-2"><Bot className="size-4 text-green" /> <span className="font-medium">{view?.clientName ?? "Unknown agent"}</span></div>
        <p className="text-muted">Requested scopes: {view?.requestedScopes?.join(", ") ?? "chipin.read"}</p>
        {view?.emailHint ? <p className="text-muted">Requested for: {view.emailHint}</p> : null}
        <p className="flex items-center gap-1.5 text-[0.75rem] text-muted"><ShieldCheck className="size-3.5" /> You stay in control: revoke access any time.</p>
      </div>

      {done ? (
        <p className="mt-5 rounded-xl bg-green-soft px-3 py-2 text-[0.8125rem] text-green-deep">
          Connected. You can close this tab — the agent will pick it up.
        </p>
      ) : (
        <form
          className="mt-5 space-y-3"
          onSubmit={async (event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            setPending(true);
            try {
              await apiClient("/agents/claims/complete", {
                method: "POST",
                body: { attemptToken, userCode: String(data.get("userCode") ?? "").replace(/\s/g, "") },
              });
              setDone(true);
              toast.success("Agent connected");
            } catch (err) {
              toast.error(err instanceof ApiRequestError ? err.message : "Could not confirm the code");
            } finally {
              setPending(false);
            }
          }}
        >
          <Field>
            <Label htmlFor="userCode">Six-digit code</Label>
            <Input id="userCode" name="userCode" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} placeholder="418902" className="numeric text-center text-lg tracking-[0.4em]" required />
          </Field>
          <Button type="submit" className="w-full" loading={pending}>Confirm and connect</Button>
        </form>
      )}
    </Card>
  );
}
