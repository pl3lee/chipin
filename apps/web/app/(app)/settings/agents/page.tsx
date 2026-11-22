import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { AgentConnectionDTO } from "@chipin/contracts";
import Link from "next/link";
import { ArrowLeft, Bot } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ApiRequestError, apiFetch, errorMessage } from "@/lib/api";
import { requireSession } from "@/lib/session";
import { AgentConnections } from "./_components/agent-connections";
import { ConnectAgent } from "./_components/connect-agent";

export const metadata = { title: "Agent access" };

async function resolveOrigin(): Promise<string> {
  if (process.env.PUBLIC_BASE_URL) return process.env.PUBLIC_BASE_URL.replace(/\/$/, "");
  try {
    const head = await headers();
    const host = head.get("host") ?? "localhost:3000";
    const proto = host.startsWith("localhost") || host.startsWith("127.") || host.startsWith("0.0.0.0") ? "http" : "https";
    return `${proto}://${host}`;
  } catch {
    return "http://localhost:3000";
  }
}

export default async function AgentSettingsPage() {
  await requireSession();
  const origin = await resolveOrigin();

  let connections: AgentConnectionDTO[] | null = null;
  let unavailable: string | null = null;
  try {
    connections = await apiFetch<AgentConnectionDTO[]>("/agents");
  } catch (error) {
    if (error instanceof ApiRequestError && (error.status === 401 || error.code === "unauthorized")) redirect("/login");
    unavailable = errorMessage(error);
  }

  return (
    <div className="animate-rise">
      <Link href="/settings" className="mb-3 inline-flex items-center gap-1 text-[0.75rem] text-muted hover:text-ink">
        <ArrowLeft className="size-3" /> Settings
      </Link>
      <PageHeader
        eyebrow="MCP + auth.md"
        title="Agent access"
        subtitle="Agents you have let into your ledger, the scopes they hold, and one-click revocation."
        actions={<Badge tone="outline">{connections?.length ?? 0} {connections?.length === 1 ? "connection" : "connections"}</Badge>}
      />

      <div className="grid gap-4 xl:grid-cols-[1.15fr_1fr] xl:items-start">
        <ConnectAgent origin={origin} />

        {connections === null ? (
          <EmptyState
            icon={<Bot className="size-6" />}
            title="Agent connections aren't available yet"
            description={`GET /api/agents answered with: ${unavailable ?? "no data"}. The page is wired to AgentConnectionDTO[] and fills in when the agent surface ships.`}
          />
        ) : connections.length === 0 ? (
          <EmptyState
            icon={<Bot className="size-6" />}
            title="No agents connected"
            description="Run the command on the left in an MCP client. When it shows you a code, confirm it here and it will appear in this list."
          />
        ) : (
          <AgentConnections connections={connections} />
        )}
      </div>
    </div>
  );
}
