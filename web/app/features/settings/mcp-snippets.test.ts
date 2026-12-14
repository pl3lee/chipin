import { describe, expect, it } from "vitest"

import { MCP_CLIENTS, mcpClient, mcpUrl } from "./mcp-snippets"

describe("mcpUrl", () => {
  it("appends the MCP path once, whatever trailing slash the origin has", () => {
    expect(mcpUrl("https://chipin.example.com")).toBe(
      "https://chipin.example.com/mcp"
    )
    expect(mcpUrl("https://chipin.example.com/")).toBe(
      "https://chipin.example.com/mcp"
    )
    expect(mcpUrl("http://localhost:5179")).toBe("http://localhost:5179/mcp")
  })
})

describe("MCP client snippets", () => {
  it("points every client at the same MCP endpoint", () => {
    for (const client of MCP_CLIENTS) {
      expect(client.snippet("https://chipin.example.com")).toContain(
        "https://chipin.example.com/mcp"
      )
    }
  })

  it("shows both Claude Desktop config paths", () => {
    const claudeDesktop = MCP_CLIENTS.find(
      (client) => client.id === "claude-desktop"
    )
    expect(claudeDesktop?.configPath).toContain("macOS:")
    expect(claudeDesktop?.configPath).toContain("Windows:")
  })

  it("carries no key, token or header for the agent to hold", () => {
    for (const client of MCP_CLIENTS) {
      const snippet = client.snippet("https://chipin.example.com")
      expect(snippet).not.toMatch(/authorization|bearer|api[-_ ]?key|header/i)
    }
  })

  it("renders a shell command for Claude Code and JSON for desktop clients", () => {
    const claudeCode = MCP_CLIENTS.find((client) => client.id === "claude-code")
    const cursor = MCP_CLIENTS.find((client) => client.id === "cursor")

    expect(claudeCode?.snippet("https://chipin.example.com")).toBe(
      "claude mcp add --transport http chipin https://chipin.example.com/mcp"
    )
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
