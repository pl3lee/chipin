import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Card } from "@/components/ui/card";
import { Bot } from "lucide-react";

export const metadata = { title: "Agent access" };

export default function AgentSettingsPage() {
  return (
    <div className="animate-rise">
      <PageHeader
        eyebrow="MCP + auth.md"
        title="Agent access"
        subtitle="Agents you have given access to your books, with scopes and revocation."
      />
      <Card className="mb-4 p-5">
        <p className="text-[0.6875rem] uppercase tracking-[0.14em] text-muted">Connect an agent</p>
        <pre className="mt-2 overflow-x-auto rounded-xl bg-ink p-4 text-[0.75rem] text-paper/85">
          <code>{'claude mcp add chipin --transport http https://chipin.billylee.me/mcp'}</code>
        </pre>
        <p className="mt-2 text-[0.75rem] text-muted">
          The agent registers, shows you a six-digit code, and waits for you to confirm it while signed in.
        </p>
      </Card>
      <EmptyState icon={<Bot className="size-6" />} title="No agents connected" description="Connections, scopes, recent calls and revoke controls land here." />
    </div>
  );
}
