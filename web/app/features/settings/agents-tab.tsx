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
import { Copy, ExternalLink, Unplug } from "lucide-react"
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
import { SettingsSection } from "~/features/settings/settings-section"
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
  const [confirmOpen, setConfirmOpen] = useState(false)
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
    setConfirmOpen(false)

    try {
      await disconnectConnection.mutateAsync({ connectionId: connection.id })
      await queryClient.invalidateQueries()
      toast.success(`${connection.client.name} disconnected.`)
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  return (
    <>
      <SettingsSection title="Connect an agent">
        <div className="space-y-5">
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
              className="flex w-full flex-wrap justify-start overflow-visible"
              onValueChange={(value) => {
                const next = value[0]
                if (next) {
                  setClientId(next as McpClientId)
                }
              }}
              value={[clientId]}
            >
              {MCP_CLIENTS.map((option) => (
                <ToggleGroupItem
                  className="h-auto min-h-11 max-w-full whitespace-normal px-2 text-center leading-tight"
                  key={option.id}
                  value={option.id}
                >
                  {option.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 py-2">
                {clientId === "claude-code" ? (
                  <p className="text-muted-foreground text-xs">
                    {client.configPath}
                  </p>
                ) : (
                  <ul className="flex min-w-0 flex-col gap-2 text-muted-foreground text-xs">
                    {client.configPath.split(" · ").map((entry) => {
                      const [platform, path] = entry.includes(": ")
                        ? entry.split(": ")
                        : ["", entry]
                      return (
                        <li
                          className="flex flex-wrap items-center gap-2"
                          key={entry}
                        >
                          {platform ? <span>{platform}</span> : null}
                          <code className="wrap-anywhere min-w-0">{path}</code>
                          <Button
                            aria-label={
                              platform
                                ? `Copy ${platform} config path`
                                : "Copy config path"
                            }
                            className="h-11"
                            onClick={() =>
                              void copyText(path, "Config path copied.")
                            }
                            size="sm"
                            type="button"
                            variant="ghost"
                          >
                            Copy path
                          </Button>
                        </li>
                      )
                    })}
                  </ul>
                )}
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
              <pre className="wrap-anywhere whitespace-pre-wrap font-mono text-xs leading-relaxed">
                <code>{snippet}</code>
              </pre>
            </div>
            <p className="text-muted-foreground text-sm">
              Agents without a browser show a code. Enter it under{" "}
              <strong className="font-medium text-foreground">
                Approve a device
              </strong>
              . Only enter a code shown by an agent you set up. Approving a code
              gives that agent the access listed on the approval screen.{" "}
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
      </SettingsSection>

      <SettingsSection title="Approve a device">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <Link
            className={cn(
              buttonVariants({ variant: "outline" }),
              "h-auto min-h-11 w-fit max-w-full whitespace-normal"
            )}
            to="/device"
          >
            Open device approval
          </Link>
        </div>
      </SettingsSection>

      <SettingsSection title="Connected agents">
        <div className="space-y-3">
          {connectionsQuery.isPending ? (
            <div className="space-y-2">
              {[0, 1].map((row) => (
                <div className="flex items-center gap-3" key={row}>
                  <div className="min-w-0 flex-1 space-y-2">
                    <Skeleton className="h-4 w-32 max-w-full" />
                    <Skeleton className="h-3 w-44 max-w-full" />
                  </div>
                  <Skeleton className="h-8 w-24" />
                </div>
              ))}
            </div>
          ) : connectionsQuery.isError ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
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
            <ul className="divide-y divide-border border-border border-t">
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
                        <p className="font-mono text-muted-foreground text-xs">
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
                      className="h-auto min-h-11 max-w-full whitespace-normal"
                      disabled={disconnectConnection.isPending}
                      onClick={() => {
                        setConfirming(connection)
                        setConfirmOpen(true)
                      }}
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
      </SettingsSection>

      <Dialog
        onOpenChange={setConfirmOpen}
        onOpenChangeComplete={(open) => {
          if (!open) {
            setConfirming(null)
          }
        }}
        open={confirmOpen}
      >
        <DialogContent className="wrap-anywhere overflow-y-auto">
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
              onClick={() => setConfirmOpen(false)}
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
    </>
  )
}
