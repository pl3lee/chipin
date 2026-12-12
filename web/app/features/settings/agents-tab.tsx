import {
  clientHost,
  connectionAccessLabel,
  connectionMeta,
} from "@chipin/core/agent-connection"
import type { ConnectionResponseBody } from "@chipin/core/generated/model"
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
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card"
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
import {
  MCP_CLIENTS,
  type McpClientId,
  mcpClient,
  mcpUrl,
} from "~/features/settings/mcp-snippets"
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
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Bot className="size-4" />
            </span>
            <div>
              <CardTitle>Connect an agent</CardTitle>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-medium text-muted-foreground text-xs">
                MCP endpoint
              </p>
              <p className="break-all font-mono text-sm">{mcpUrl(origin)}</p>
            </div>
            <Button
              onClick={() =>
                void copyText(mcpUrl(origin), "MCP endpoint copied.")
              }
              size="sm"
              type="button"
              variant="outline"
            >
              <Copy />
              Copy
            </Button>
          </div>

          <div className="flex flex-col gap-3">
            <ToggleGroup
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

            <div className="overflow-hidden rounded-lg border border-border bg-muted/40">
              <div className="flex flex-wrap items-center justify-between gap-2 border-border border-b px-4 py-2">
                <p className="font-mono text-muted-foreground text-xs">
                  {client.configPath}
                </p>
                <Button
                  onClick={() =>
                    void copyText(snippet, `${client.label} config copied.`)
                  }
                  size="xs"
                  type="button"
                  variant="outline"
                >
                  <Copy />
                  Copy config
                </Button>
              </div>
              <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed">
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
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <MonitorSmartphone className="size-4" />
            </span>
            <div>
              <CardTitle>Approve a device</CardTitle>
            </div>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-muted-foreground text-sm">
            An agent on a device without a browser shows a code. Enter it here
            to let it use your account.
          </p>
          <Link
            className={cn(buttonVariants({ variant: "outline" }))}
            to="/device"
          >
            Approve a device
          </Link>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Plug className="size-4" />
            </span>
            <div>
              <CardTitle>Connected agents</CardTitle>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {connectionsQuery.isPending ? (
            <div className="space-y-2">
              {[0, 1].map((row) => (
                <div
                  className="flex items-center gap-3 rounded-lg border border-border px-3 py-3"
                  key={row}
                >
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
            <p className="rounded-lg border border-border border-dashed px-3 py-6 text-center text-muted-foreground text-sm">
              No agents connected yet.
            </p>
          ) : (
            <ul className="divide-y divide-dashed divide-border">
              {connections.map((connection) => {
                const host = clientHost(connection.client)
                return (
                  <li
                    className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center"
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
        </CardContent>
      </Card>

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
    </div>
  )
}
