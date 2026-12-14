export type McpClientId = "claude-code" | "claude-desktop" | "cursor"

export type McpClientDefinition = {
  configPath: string
  id: McpClientId
  label: string
  snippet: (origin: string) => string
}

export const mcpUrl = (origin: string) => `${origin.replace(/\/+$/, "")}/mcp`

// No snippet carries a key, token or header: the agent opens ChipIn's sign-in
// itself and the person approves it there or with a device code.
export const MCP_CLIENTS: readonly [
  McpClientDefinition,
  ...McpClientDefinition[],
] = [
  {
    configPath: "Run in your terminal",
    id: "claude-code",
    label: "Claude Code",
    snippet: (origin) =>
      `claude mcp add --transport http chipin ${mcpUrl(origin)}`,
  },
  {
    configPath:
      "macOS: ~/Library/Application Support/Claude/claude_desktop_config.json · Windows: %APPDATA%\\Claude\\claude_desktop_config.json",
    id: "claude-desktop",
    label: "Claude Desktop",
    snippet: (origin) =>
      JSON.stringify(
        {
          mcpServers: {
            chipin: { type: "http", url: mcpUrl(origin) },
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
          mcpServers: { chipin: { url: mcpUrl(origin) } },
        },
        null,
        2
      ),
  },
]

export const mcpClient = (id: McpClientId): McpClientDefinition =>
  MCP_CLIENTS.find((client) => client.id === id) ?? MCP_CLIENTS[0]
