"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import type { AgentConnectionDTO } from "@chipin/contracts";
import { Bot, Clock, RefreshCw, ShieldOff } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { describeError, redirectToLogin } from "@/components/insights/errors";
import { apiClient } from "@/lib/api-client";
import { formatDate, relativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";

function statusOf(agent: AgentConnectionDTO): { label: string; tone: "green" | "amber" | "neutral" | "coral" } {
  if (agent.status === "active") return { label: "active", tone: "green" };
  if (agent.status === "pending_claim") return { label: "waiting for a human", tone: "amber" };
  if (agent.status === "revoked") return { label: "revoked", tone: "neutral" };
  return { label: "expired", tone: "neutral" };
}

export function AgentConnections({ connections }: { connections: AgentConnectionDTO[] }) {
  const router = useRouter();
  const [revoking, setRevoking] = useState<AgentConnectionDTO | null>(null);
  const [pending, setPending] = useState(false);

  const ordered = useMemo(
    () =>
      [...connections].sort((a, b) => {
        const rank = (agent: AgentConnectionDTO) => (agent.status === "pending_claim" ? 0 : agent.status === "active" ? 1 : 2);
        return rank(a) - rank(b) || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }),
    [connections],
  );

  async function revoke(agent: AgentConnectionDTO) {
    setPending(true);
    try {
      await apiClient(`/agents/${agent.id}`, { method: "DELETE" });
      toast.success("Access revoked — every token it minted is dead");
      setRevoking(null);
      router.refresh();
    } catch (error) {
      const detail = describeError(error);
      if (detail.unauthorized) return redirectToLogin();
      toast.error(detail.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-[0.6875rem] uppercase tracking-[0.16em] text-muted">Connections</h2>
        <p className="text-[0.6875rem] text-muted">{ordered.length} total</p>
      </div>

      <div className="space-y-3">
        {ordered.map((agent) => {
          const status = statusOf(agent);
          const claimExpired = agent.claimExpiresAt ? new Date(agent.claimExpiresAt).getTime() < Date.now() : false;
          return (
            <Card key={agent.id} className={cn("p-4", agent.status === "pending_claim" && "border-amber/40 bg-amber-soft/20")}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-2.5">
                  <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-paper-deep text-muted">
                    <Bot className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="truncate text-[0.9rem] font-medium">{agent.clientName ?? "Unnamed MCP client"}</h3>
                      <Badge tone={status.tone}>{status.label}</Badge>
                      <Badge tone="outline">{agent.type.replace("_", " ")}</Badge>
                    </div>
                    <p className="mt-0.5 truncate text-[0.6875rem] text-muted">
                      Registered {formatDate(agent.createdAt)} · {agent.totalCalls} {agent.totalCalls === 1 ? "call" : "calls"}
                      {agent.lastUsedAt ? ` · last used ${relativeTime(agent.lastUsedAt)}` : " · never used"}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {agent.scopes.length === 0 ? (
                        <span className="text-[0.6875rem] text-muted">no scopes</span>
                      ) : (
                        agent.scopes.map((scope) => (
                          <span key={scope} className="numeric rounded-full border border-line-strong bg-card px-2 py-0.5 text-[0.625rem] text-ink-soft">
                            {scope}
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                {agent.status === "pending_claim" || agent.status === "active" ? (
                  <Button variant="danger" size="sm" onClick={() => setRevoking(agent)}>
                    <ShieldOff className="size-3.5" /> Revoke
                  </Button>
                ) : null}
              </div>

              {agent.status === "pending_claim" ? (
                <p className="mt-3 flex items-center gap-1.5 rounded-lg bg-amber-soft px-2.5 py-1.5 text-[0.75rem] text-amber">
                  <Clock className="size-3" />
                  {claimExpired
                    ? `The claim code expired ${agent.claimExpiresAt ? relativeTime(agent.claimExpiresAt) : "recently"} — ask the agent to start again.`
                    : `Waiting for you to confirm the six-digit code. It expires ${agent.claimExpiresAt ? relativeTime(agent.claimExpiresAt) : "soon"}.`}
                </p>
              ) : null}

              {agent.recentActions.length > 0 ? (
                <div className="mt-3 border-t border-line pt-2.5">
                  <p className="text-[0.625rem] uppercase tracking-[0.12em] text-muted">Recent actions</p>
                  <ul className="mt-1 space-y-0.5">
                    {agent.recentActions.slice(0, 4).map((action) => (
                      <li key={action.id} className="flex items-baseline justify-between gap-3 text-[0.75rem] text-ink-soft">
                        <span className="min-w-0 truncate">
                          {action.tool && action.tool !== action.action ? (
                            <>
                              <code className="numeric text-[0.6875rem] text-muted">{action.tool}</code>{" "}
                              <span>{action.action}</span>
                            </>
                          ) : (
                            <code className="numeric text-[0.6875rem] text-muted">{action.action}</code>
                          )}
                        </span>
                        <span className="shrink-0 text-[0.6875rem] text-muted">{relativeTime(action.createdAt)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : agent.userAgent ? (
                <p className="mt-3 truncate border-t border-line pt-2.5 text-[0.6875rem] text-muted">Client: {agent.userAgent}</p>
              ) : null}
            </Card>
          );
        })}
      </div>

      <p className="mt-3 flex items-center gap-1.5 text-[0.6875rem] text-muted">
        <RefreshCw className="size-3" /> Revoking is immediate: tokens stop working and the connection stays here as a record.
      </p>

      <Dialog open={Boolean(revoking)} onOpenChange={(open) => { if (!open) setRevoking(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Revoke {revoking?.clientName ?? "this agent"}?</DialogTitle>
            <DialogDescription>
              Every token it minted dies immediately and it loses the scopes below. The agent must go through the claim
              ceremony again to reconnect.
            </DialogDescription>
          </DialogHeader>
          <p className="flex flex-wrap gap-1">
            {(revoking?.scopes ?? []).map((scope) => (
              <span key={scope} className="numeric rounded-full border border-line-strong px-2 py-0.5 text-[0.625rem] text-muted">{scope}</span>
            ))}
          </p>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setRevoking(null)}>Keep access</Button>
            <Button variant="danger" size="sm" loading={pending} onClick={() => revoking && revoke(revoking)}>Revoke access</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
