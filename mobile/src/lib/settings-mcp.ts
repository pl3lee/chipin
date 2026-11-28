export type McpClientId = "claude-code" | "claude-desktop" | "cursor"

export type McpClientDefinition = {
  configPath: string
  id: McpClientId
  label: string
  snippet: (origin: string) => string
}

export const mcpUrl = (origin: string) => `${origin.replace(/\/+$/, "")}/mcp`

const BEARER = "cik_your_api_key"

export const MCP_CLIENTS: readonly [
  McpClientDefinition,
  ...McpClientDefinition[],
] = [
  {
    configPath: "Run in your terminal",
    id: "claude-code",
    label: "Claude Code",
    snippet: (origin) =>
      [
        `claude mcp add --transport http chipin ${mcpUrl(origin)} \\`,
        `  --header "Authorization: Bearer ${BEARER}"`,
      ].join("\n"),
  },
  {
    configPath:
      "~/Library/Application Support/Claude/claude_desktop_config.json",
    id: "claude-desktop",
    label: "Claude Desktop",
    snippet: (origin) =>
      JSON.stringify(
        {
          mcpServers: {
            chipin: {
              headers: { Authorization: `Bearer ${BEARER}` },
              type: "http",
              url: mcpUrl(origin),
            },
          },
        },
        null,
        2
      ),
  },
  {
    configPath: "~/.cursor/mcp.json",
    id: "cursor",
    label: "Cursor",
    snippet: (origin) =>
      JSON.stringify(
        {
          mcpServers: {
            chipin: {
              headers: { Authorization: `Bearer ${BEARER}` },
              url: mcpUrl(origin),
            },
          },
        },
        null,
        2
      ),
  },
]

export const mcpClient = (id: McpClientId): McpClientDefinition =>
  MCP_CLIENTS.find((client) => client.id === id) ?? MCP_CLIENTS[0]
