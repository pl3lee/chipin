import {
  clientHost,
  connectionAccessLabel,
  connectionMeta,
} from "@chipin/core/agent-connection"
import type { ConnectionResponseBody } from "@chipin/core/generated/model"
import {
  MCP_CLIENTS,
  type McpClientId,
  mcpClient,
  mcpUrl,
} from "@chipin/core/mcp-setup"
import { useQueryClient } from "@tanstack/react-query"
import {
  Bot,
  Copy,
  ExternalLink,
  MonitorSmartphone,
  Plug,
  Unplug,
} from "lucide-react"
import { useState } from "react"
import { Link } from "react-router"
import { toast } from "sonner"
import { Button, buttonVariants } from "~/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog"
import { Skeleton } from "~/components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group"
import { errorMessage } from "~/features/shell/error-message"
import {
  useDeleteV1OauthConnectionsConnectionId,
  useListV1OauthConnections,
} from "~/generated/api/client"
import { successData } from "~/lib/api-response"
import { cn } from "~/lib/utils"

export type AgentsTabProps = {
  origin: string
}

export function AgentsTab({ origin }: AgentsTabProps) {
  const queryClient = useQueryClient()
  const connectionsQuery = useListV1OauthConnections()
  const disconnectConnection = useDeleteV1OauthConnectionsConnectionId()
  const [clientId, setClientId] = useState<McpClientId>("claude-code")
  const [confirming, setConfirming] = useState<ConnectionResponseBody | null>(
    null
  )
  const client = mcpClient(clientId)
  const snippet = client.snippet(origin)
  const connections = successData(connectionsQuery.data?.data) ?? []

  const copyText = async (value: string, message: string) => {
    try {
      await navigator.clipboard.writeText(value)
      toast.success(message)
    } catch {
      toast.error("Could not copy to the clipboard.")
    }
  }

  const disconnect = async (connection: ConnectionResponseBody) => {
    setConfirming(null)

    try {
      await disconnectConnection.mutateAsync({ connectionId: connection.id })
      await queryClient.invalidateQueries()
      toast.success(`${connection.client.name} disconnected.`)
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  return (
    <section className="overflow-hidden rounded-[10px] border border-border bg-card">
      <header className="flex items-start gap-2.5 border-border border-b px-6 py-5">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Bot className="size-4" />
        </span>
        <h2 className="font-heading font-semibold text-lg tracking-tight">
          Connect an agent
        </h2>
      </header>

      <div className="space-y-5 px-6 py-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="font-medium text-muted-foreground text-xs">
              MCP endpoint
            </p>
            <p className="break-all font-mono text-sm">{mcpUrl(origin)}</p>
          </div>
          <Button
            className="h-11 w-fit sm:h-9"
            onClick={() =>
              void copyText(mcpUrl(origin), "MCP endpoint copied.")
            }
            type="button"
            variant="outline"
          >
            <Copy />
            Copy
          </Button>
        </div>

        <div className="flex flex-col gap-3">
          <ToggleGroup
            className="max-w-full [mask-image:linear-gradient(to_right,black_calc(100%-1.5rem),transparent)] sm:[mask-image:none]"
            onValueChange={(value) => {
              const next = value[0]
              if (next) {
                setClientId(next as McpClientId)
              }
            }}
            value={[clientId]}
          >
            {MCP_CLIENTS.map((option) => (
              <ToggleGroupItem key={option.id} value={option.id}>
                {option.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>

          <div className="overflow-hidden rounded-lg bg-muted/50">
            <div className="flex flex-wrap items-center justify-between gap-2 border-border border-b px-4 py-2">
              <p className="break-all font-mono text-muted-foreground text-xs">
                {client.configPath}
              </p>
              <Button
                className="h-11 sm:h-8"
                onClick={() =>
                  void copyText(snippet, `${client.label} config copied.`)
                }
                size="sm"
                type="button"
                variant="outline"
              >
                <Copy />
                Copy config
              </Button>
            </div>
            <pre className="whitespace-pre-wrap break-words p-4 font-mono text-xs leading-relaxed">
              <code>{snippet}</code>
            </pre>
          </div>
          <p className="text-muted-foreground text-sm">
            Agents without a browser show a code. Enter it under{" "}
            <strong className="font-medium text-foreground">
              Approve a device
            </strong>
            .{" "}
            <a
              className="inline-flex items-center gap-1 text-primary underline underline-offset-4"
              href="/auth.md"
              rel="noreferrer"
              target="_blank"
            >
              How agents connect
              <ExternalLink className="size-3" />
            </a>
          </p>
        </div>
      </div>

      <header className="flex items-start gap-2.5 border-border border-t px-6 py-5">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <MonitorSmartphone className="size-4" />
        </span>
        <h2 className="font-heading font-semibold text-lg tracking-tight">
          Approve a device
        </h2>
      </header>
      <div className="flex flex-col gap-3 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-muted-foreground text-sm">
          An agent on a device without a browser shows a code. Enter it here to
          let it use your account.
        </p>
        <Link
          className={cn(
            buttonVariants({ variant: "outline" }),
            "w-fit shrink-0"
          )}
          to="/device"
        >
          Approve a device
        </Link>
      </div>

      <header className="flex items-start gap-2.5 border-border border-t px-6 py-5">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Plug className="size-4" />
        </span>
        <h2 className="font-heading font-semibold text-lg tracking-tight">
          Connected agents
        </h2>
      </header>
      <div className="space-y-3 px-6 py-5">
        {connectionsQuery.isPending ? (
          <div className="space-y-2">
            {[0, 1].map((row) => (
              <div className="flex items-center gap-3" key={row}>
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3 w-44" />
                </div>
                <Skeleton className="h-8 w-24" />
              </div>
            ))}
          </div>
        ) : connectionsQuery.isError ? (
          <div className="flex items-center justify-between gap-3">
            <p className="text-muted-foreground text-sm">
              {errorMessage(connectionsQuery.error)}
            </p>
            <Button
              onClick={() => void connectionsQuery.refetch()}
              type="button"
              variant="outline"
            >
              Try again
            </Button>
          </div>
        ) : connections.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No agents connected yet
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {connections.map((connection) => {
              const host = clientHost(connection.client)
              return (
                <li
                  className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center"
                  key={connection.id}
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-sm">
                      {connection.client.name}
                    </p>
                    {host ? (
                      <p className="truncate font-mono text-muted-foreground text-xs">
                        {host}
                      </p>
                    ) : null}
                    <p className="mt-1 text-muted-foreground text-xs">
                      {connectionAccessLabel(connection.scopes)}
                      {" · "}
                      {connectionMeta(
                        connection.created_at,
                        connection.last_used_at
                      )}
                    </p>
                  </div>
                  <Button
                    className="w-fit"
                    disabled={disconnectConnection.isPending}
                    onClick={() => setConfirming(connection)}
                    type="button"
                    variant="outline"
                  >
                    <Unplug />
                    Disconnect
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <Dialog
        onOpenChange={(open) => {
          if (!open) {
            setConfirming(null)
          }
        }}
        open={confirming !== null}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {confirming
                ? `Disconnect ${confirming.client.name}?`
                : "Disconnect?"}
            </DialogTitle>
            <DialogDescription>
              {confirming
                ? `${confirming.client.name} loses access at once.`
                : "It loses access at once."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              onClick={() => setConfirming(null)}
              type="button"
              variant="ghost"
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (confirming) {
                  void disconnect(confirming)
                }
              }}
              type="button"
              variant="destructive"
            >
              Disconnect
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
