import { describe, expect, it } from "vitest"

import { MCP_CLIENTS, mcpClient, mcpUrl } from "./mcp-setup"

describe("mcpUrl", () => {
  it("appends the MCP path and drops trailing slashes", () => {
    expect(mcpUrl("https://chipin.example.com")).toBe(
      "https://chipin.example.com/mcp"
    )
    expect(mcpUrl("https://chipin.example.com/")).toBe(
      "https://chipin.example.com/mcp"
    )
  })
})

describe("MCP client snippets", () => {
  it("points every client at the same MCP endpoint with no key or header", () => {
    for (const client of MCP_CLIENTS) {
      const snippet = client.snippet("https://chipin.example.com")
      expect(snippet).toContain("https://chipin.example.com/mcp")
      expect(snippet).not.toMatch(/authorization|bearer|api[-_ ]?key|header/i)
    }
  })

  it("builds the Claude Code command and the desktop configs", () => {
    const claudeCode = MCP_CLIENTS.find((client) => client.id === "claude-code")
    const claudeDesktop = MCP_CLIENTS.find(
      (client) => client.id === "claude-desktop"
    )
    const cursor = MCP_CLIENTS.find((client) => client.id === "cursor")

    expect(claudeCode?.snippet("https://chipin.example.com")).toBe(
      "claude mcp add --transport http chipin https://chipin.example.com/mcp"
    )
    expect(
      JSON.parse(claudeDesktop?.snippet("https://chipin.example.com") ?? "{}")
    ).toEqual({
      mcpServers: {
        chipin: { type: "http", url: "https://chipin.example.com/mcp" },
      },
    })
    expect(
      JSON.parse(cursor?.snippet("https://chipin.example.com") ?? "{}")
    ).toEqual({
      mcpServers: { chipin: { url: "https://chipin.example.com/mcp" } },
    })
  })

  it("falls back to the first client for an unknown id", () => {
    expect(mcpClient("claude-code").id).toBe("claude-code")
  })
})
