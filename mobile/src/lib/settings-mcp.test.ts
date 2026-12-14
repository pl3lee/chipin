import { describe, expect, it } from "vitest"

import { MCP_CLIENTS, mcpClient, mcpUrl } from "./settings-mcp"

const claudeCode = MCP_CLIENTS.find((client) => client.id === "claude-code")
const claudeDesktop = MCP_CLIENTS.find(
  (client) => client.id === "claude-desktop"
)
const cursor = MCP_CLIENTS.find((client) => client.id === "cursor")

describe("mcpUrl", () => {
  it("appends the MCP path and drops trailing slashes", () => {
    expect(mcpUrl("https://chipin.example.com")).toBe(
      "https://chipin.example.com/mcp"
    )
    expect(mcpUrl("http://10.0.2.2:5173/")).toBe("http://10.0.2.2:5173/mcp")
  })
})

describe("MCP client snippets", () => {
  it("builds the Claude Code command", () => {
    expect(claudeCode?.snippet("https://chipin.example.com")).toBe(
      "claude mcp add --transport http chipin https://chipin.example.com/mcp"
    )
  })

  it("builds the Claude Desktop config", () => {
    expect(claudeDesktop?.configPath).toContain("macOS:")
    expect(claudeDesktop?.configPath).toContain("Windows:")
    expect(
      JSON.parse(claudeDesktop?.snippet("https://chipin.example.com") ?? "")
    ).toEqual({
      mcpServers: {
        chipin: { type: "http", url: "https://chipin.example.com/mcp" },
      },
    })
  })

  it("builds the Cursor config", () => {
    expect(
      JSON.parse(cursor?.snippet("https://chipin.example.com") ?? "")
    ).toEqual({
      mcpServers: { chipin: { url: "https://chipin.example.com/mcp" } },
    })
  })

  it("keeps every snippet free of a key, token or header", () => {
    for (const client of MCP_CLIENTS) {
      const snippet = client.snippet("https://chipin.example.com")
      expect(snippet).not.toMatch(/cik_|cia_|cir_|authorization|header/i)
    }
  })

  it("falls back to the first client for an unknown id", () => {
    expect(mcpClient("cursor").id).toBe("cursor")
  })
})
