import Link from "next/link";
import { ArrowUpRight, KeyRound, ShieldCheck } from "lucide-react";
import { Card } from "@/components/ui/card";
import { CopyField } from "./copy-field";

/**
 * The "connect an agent" panel. Everything here is copy-pasteable: the MCP endpoint, the auth.md
 * discovery URLs, and the claim ceremony in the order the agent walks through it.
 */
export function ConnectAgent({ origin }: { origin: string }) {
  const mcpCommand = `claude mcp add chipin --transport http ${origin}/mcp`;
  const discovery = [
    { label: "MCP endpoint", value: `${origin}/mcp` },
    { label: "Protected resource metadata", value: `${origin}/.well-known/oauth-protected-resource` },
    { label: "Authorization server metadata", value: `${origin}/.well-known/oauth-authorization-server` },
    { label: "auth.md", value: `${origin}/auth.md` },
  ];

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[0.6875rem] uppercase tracking-[0.16em] text-muted">Connect an agent</p>
          <h2 className="mt-1 font-display text-2xl">Point a client at your books</h2>
          <p className="mt-1 max-w-prose text-[0.8125rem] text-muted">
            ChipIn speaks MCP over Streamable HTTP and uses the{" "}
            <a href="/auth.md" className="font-medium text-green underline underline-offset-2">auth.md</a> profile for
            the handshake. Nothing is shared until you confirm a six-digit code in this browser.
          </p>
        </div>
        <Link
          href="/auth.md"
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-line-strong bg-card px-2.5 text-[0.75rem] font-medium hover:bg-paper-deep"
        >
          Read auth.md <ArrowUpRight className="size-3" />
        </Link>
      </div>

      <div className="mt-4 space-y-2">
        <CopyField label="Add it in Claude Code" value={mcpCommand} />
        <div className="grid gap-2 sm:grid-cols-2">
          {discovery.map((entry) => (
            <CopyField key={entry.label} label={entry.label} value={entry.value} />
          ))}
        </div>
      </div>

      <div className="mt-5 rounded-xl border border-line bg-paper/50 p-4">
        <p className="flex items-center gap-1.5 text-[0.6875rem] uppercase tracking-[0.12em] text-muted">
          <KeyRound className="size-3" /> Device-code claim, in order
        </p>
        <ol className="mt-2 space-y-2 text-[0.8125rem] text-ink-soft">
          <li className="flex gap-2">
            <span className="numeric mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-ink text-[0.5625rem] font-semibold text-paper">1</span>
            <span>
              The agent posts <code className="numeric">/agent/identity</code> and gets a{" "}
              <code className="numeric">user_code</code> plus a <code className="numeric">verification_uri</code>.
            </span>
          </li>
          <li className="flex gap-2">
            <span className="numeric mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-ink text-[0.5625rem] font-semibold text-paper">2</span>
            <span>It shows you the code. You sign in here and confirm it on the claim page — the agent never sees your password.</span>
          </li>
          <li className="flex gap-2">
            <span className="numeric mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-ink text-[0.5625rem] font-semibold text-paper">3</span>
            <span>
              The agent polls <code className="numeric">/oauth2/token</code> with the claim grant:
              <code className="numeric"> authorization_pending</code> → <code className="numeric">slow_down</code> → a bearer token.
            </span>
          </li>
          <li className="flex gap-2">
            <span className="numeric mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-ink text-[0.5625rem] font-semibold text-paper">4</span>
            <span>
              Calls go to <code className="numeric">/mcp</code> with <code className="numeric">Authorization: Bearer …</code>. Tokens last an
              hour and can be exchanged with the identity assertion.
            </span>
          </li>
        </ol>
        <p className="mt-3 flex items-start gap-1.5 text-[0.6875rem] text-muted">
          <ShieldCheck className="mt-0.5 size-3 shrink-0" />
          <span>
            Anonymous clients start read-only. Confirming the code upgrades to{" "}
            <code className="numeric">chipin.read chipin.write chipin.profile</code>; every write lands in the audit trail below.
          </span>
        </p>
      </div>
    </Card>
  );
}
