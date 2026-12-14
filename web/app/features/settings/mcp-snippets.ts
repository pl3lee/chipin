export type McpClientId = "claude-code" | "claude-desktop" | "cursor"

export type McpClientDefinition = {
  configPath: string
  id: McpClientId
  label: string
  language: "bash" | "json"
  snippet: (origin: string) => string
}

export const mcpUrl = (origin: string) => `${origin.replace(/\/+$/, "")}/mcp`

// Every snippet names the endpoint and nothing else: the agent opens the
// person's sign-in by itself, so no key, token or header goes into a config.
export const MCP_CLIENTS: readonly McpClientDefinition[] = [
  {
    configPath: "Run in your terminal",
    id: "claude-code",
    label: "Claude Code",
    language: "bash",
    snippet: (origin) =>
      `claude mcp add --transport http chipin ${mcpUrl(origin)}`,
  },
  {
    configPath:
      "macOS: ~/Library/Application Support/Claude/claude_desktop_config.json · Windows: %APPDATA%\\Claude\\claude_desktop_config.json",
    id: "claude-desktop",
    label: "Claude Desktop",
    language: "json",
    snippet: (origin) =>
      JSON.stringify(
        {
          mcpServers: {
            chipin: {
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
    language: "json",
    snippet: (origin) =>
      JSON.stringify(
        {
          mcpServers: {
            chipin: {
              url: mcpUrl(origin),
            },
          },
        },
        null,
        2
      ),
  },
]

export const mcpClient = (id: McpClientId) =>
  MCP_CLIENTS.find((client) => client.id === id) ?? MCP_CLIENTS[0]
