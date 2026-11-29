import {
  Check,
  Clipboard,
  Copy,
  ExternalLink,
  Info,
  KeyRound,
  Pencil,
  Plus,
  RotateCw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "~/components/ui/alert"
import { Button } from "~/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card"
import { Input } from "~/components/ui/input"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table"
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group"
import type { APIKeyWorkspaceRow } from "~/features/api-key-workspace/api-key-workspace"
import {
  type APIKeyWorkspaceOutcome,
  useAPIKeyWorkspace,
} from "~/features/api-key-workspace/use-api-key-workspace"
import { settingsErrorMessage } from "~/features/settings/api"
import {
  MCP_CLIENTS,
  type McpClientId,
  mcpClient,
  mcpUrl,
} from "~/features/settings/mcp-snippets"

export type AgentsTabProps = {
  origin: string
}

const formatDate = (value: string | null) => {
  if (!value) {
    return "Never"
  }

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return value
  }

  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date)
}

export function AgentsTab({ origin }: AgentsTabProps) {
  const { execute, snapshot } = useAPIKeyWorkspace(true)
  const [clientId, setClientId] = useState<McpClientId>("claude-code")
  const client = mcpClient(clientId)
  const snippet = client.snippet(origin)

  const notify = (outcome: APIKeyWorkspaceOutcome) => {
    if (outcome.error) {
      toast.error(settingsErrorMessage(outcome.error))
    }
    if (outcome.success) {
      toast.success(outcome.success)
    }
  }

  const copyText = async (value: string, message: string) => {
    try {
      await navigator.clipboard.writeText(value)
      toast.success(message)
    } catch {
      toast.error("Could not copy to the clipboard.")
    }
  }

  const renderRowActions = (apiKey: APIKeyWorkspaceRow) => (
    <div className="flex flex-wrap justify-end gap-1.5">
      {apiKey.revealedKey && (
        <Button
          aria-label="Copy API key"
          disabled={snapshot.isMutating}
          onClick={() => void execute.copy(apiKey.id).then(notify)}
          size="icon-xs"
          title="Copy API key"
          type="button"
          variant="outline"
        >
          <Clipboard />
        </Button>
      )}
      {apiKey.isEditing ? (
        <>
          <Button
            aria-label="Save API key name"
            disabled={snapshot.isMutating}
            onClick={() => void execute.rename().then(notify)}
            size="icon-xs"
            title="Save API key name"
            type="button"
          >
            <Check />
          </Button>
          <Button
            aria-label="Cancel API key name edit"
            disabled={snapshot.isMutating}
            onClick={execute.cancelRename}
            size="icon-xs"
            title="Cancel API key name edit"
            type="button"
            variant="ghost"
          >
            <X />
          </Button>
        </>
      ) : (
        <Button
          aria-label="Edit API key name"
          disabled={snapshot.isMutating}
          onClick={() => execute.beginRename(apiKey)}
          size="icon-xs"
          title="Edit API key name"
          type="button"
          variant="outline"
        >
          <Pencil />
        </Button>
      )}
      <Button
        aria-label="Revoke API key"
        disabled={snapshot.isMutating}
        onClick={() => void execute.revoke(apiKey.id).then(notify)}
        size="icon-xs"
        title="Revoke API key"
        type="button"
        variant="destructive"
      >
        <Trash2 />
      </Button>
    </div>
  )

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <KeyRound className="size-4" />
            </span>
            <div>
              <CardTitle>Agent connections</CardTitle>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]"
            onSubmit={(event) => {
              event.preventDefault()
              void execute.create().then(notify)
            }}
          >
            <Input
              autoComplete="off"
              disabled={snapshot.isMutating}
              onChange={(event) => execute.updateCreateName(event.target.value)}
              placeholder="Key name, e.g. Claude Code"
              value={snapshot.createName}
            />
            <Button disabled={snapshot.isMutating} type="submit">
              <Plus />
              Create key
            </Button>
          </form>

          {snapshot.error && (
            <div className="rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-destructive text-sm">
              {snapshot.error}
            </div>
          )}

          {snapshot.latestReveal && (
            <Alert>
              <Info className="text-primary" />
              <div>
                <AlertTitle>Save this API key now</AlertTitle>
                <AlertDescription>
                  This is the only time the full key is shown. Copy it into your
                  agent's configuration before you close this page.
                </AlertDescription>
                <AlertAction>
                  <Button
                    onClick={() => void execute.copyLatest().then(notify)}
                    size="xs"
                    type="button"
                    variant="outline"
                  >
                    <Clipboard />
                    Copy new key
                  </Button>
                </AlertAction>
              </div>
            </Alert>
          )}

          <div className="space-y-2 sm:hidden">
            {snapshot.isLoading && (
              <p className="rounded-lg border border-border border-dashed px-3 py-6 text-center text-muted-foreground text-sm">
                Loading API keys...
              </p>
            )}
            {!snapshot.isLoading && snapshot.rows.length === 0 && (
              <p className="rounded-lg border border-border border-dashed px-3 py-6 text-center text-muted-foreground text-sm">
                No agent connections yet.
              </p>
            )}
            {snapshot.rows.map((apiKey) => (
              <div
                className="rounded-lg border border-border p-3"
                key={apiKey.id}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    {apiKey.isEditing ? (
                      <Input
                        aria-label="API key name"
                        autoComplete="off"
                        disabled={snapshot.isMutating}
                        onChange={(event) =>
                          execute.updateEditingName(event.target.value)
                        }
                        value={snapshot.editingName}
                      />
                    ) : (
                      <p className="truncate font-medium text-sm">
                        {apiKey.name}
                      </p>
                    )}
                    <p className="mt-1 break-all font-mono text-muted-foreground text-xs">
                      {apiKey.revealedKey ?? `${apiKey.prefix}...`}
                    </p>
                  </div>
                  {renderRowActions(apiKey)}
                </div>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 border-border border-t border-dashed pt-2 text-muted-foreground text-xs">
                  <span>Created {formatDate(apiKey.createdAt)}</span>
                  <span>Last used {formatDate(apiKey.lastUsedAt)}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="hidden overflow-hidden rounded-lg border border-border sm:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Key</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead>Last used</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {snapshot.isLoading && (
                  <TableRow>
                    <TableCell
                      className="py-8 text-center text-muted-foreground"
                      colSpan={5}
                    >
                      Loading API keys...
                    </TableCell>
                  </TableRow>
                )}

                {!snapshot.isLoading && snapshot.rows.length === 0 && (
                  <TableRow>
                    <TableCell
                      className="py-8 text-center text-muted-foreground"
                      colSpan={5}
                    >
                      No agent connections yet.
                    </TableCell>
                  </TableRow>
                )}

                {snapshot.rows.map((apiKey) => (
                  <TableRow key={apiKey.id}>
                    <TableCell className="whitespace-normal">
                      {apiKey.isEditing ? (
                        <Input
                          aria-label="API key name"
                          autoComplete="off"
                          className="min-w-40"
                          disabled={snapshot.isMutating}
                          onChange={(event) =>
                            execute.updateEditingName(event.target.value)
                          }
                          value={snapshot.editingName}
                        />
                      ) : (
                        <span className="block font-medium">{apiKey.name}</span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-normal font-mono text-muted-foreground text-xs">
                      <span className="block break-all">
                        {apiKey.revealedKey ?? `${apiKey.prefix}...`}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-normal text-muted-foreground text-xs">
                      {formatDate(apiKey.createdAt)}
                    </TableCell>
                    <TableCell className="whitespace-normal text-muted-foreground text-xs">
                      {formatDate(apiKey.lastUsedAt)}
                    </TableCell>
                    <TableCell>{renderRowActions(apiKey)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {snapshot.isFetching && !snapshot.isLoading && (
            <div className="flex items-center gap-2 text-muted-foreground text-xs">
              <RotateCw className="size-3 animate-spin" />
              Refreshing
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Sparkles className="size-4" />
            </span>
            <div>
              <CardTitle>Connect over MCP</CardTitle>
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
              Replace{" "}
              <code className="rounded-sm bg-muted px-1 py-0.5 font-mono text-xs">
                cik_your_api_key
              </code>{" "}
              with a key you create above.{" "}
              <a
                className="inline-flex items-center gap-1 text-primary underline underline-offset-4"
                href="/auth.md"
                rel="noreferrer"
                target="_blank"
              >
                How agent registration works
                <ExternalLink className="size-3" />
              </a>
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
