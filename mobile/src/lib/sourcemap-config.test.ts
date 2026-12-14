import { afterEach, describe, expect, it, vi } from "vitest"

import configFactory from "../../app.config"

type PluginEntry = string | [string, Record<string, unknown>?]

const pluginNames = (plugins: unknown): string[] =>
  (plugins as PluginEntry[]).map((entry) =>
    Array.isArray(entry) ? entry[0] : entry
  )

const posthogPlugin = (
  plugins: unknown
): [string, Record<string, unknown>?] | null => {
  const found = (plugins as PluginEntry[]).find(
    (entry) =>
      (Array.isArray(entry) ? entry[0] : entry) === "posthog-react-native/expo"
  )
  if (found === undefined || typeof found === "string") {
    return null
  }
  return found
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("source map upload plugin", () => {
  it("is absent from default builds", () => {
    vi.stubEnv("CHIPIN_UPLOAD_SOURCEMAPS", "")
    const config = configFactory({ config: {} } as never)
    expect(pluginNames(config.plugins)).not.toContain(
      "posthog-react-native/expo"
    )
  })

  it("is absent when the opt-in is not exactly true", () => {
    vi.stubEnv("CHIPIN_UPLOAD_SOURCEMAPS", "1")
    const config = configFactory({ config: {} } as never)
    expect(pluginNames(config.plugins)).not.toContain(
      "posthog-react-native/expo"
    )
  })

  it("appears only with the explicit opt-in, carrying no credentials", () => {
    vi.stubEnv("CHIPIN_UPLOAD_SOURCEMAPS", "true")
    vi.stubEnv("CHIPIN_POSTHOG_DOTENV_FILE", "")
    const config = configFactory({ config: {} } as never)
    const plugin = posthogPlugin(config.plugins)
    expect(plugin).not.toBeNull()
    const props = plugin?.[1] ?? {}
    expect(props.uploadNativeSymbols).toBe(false)
    expect(props).not.toHaveProperty("host")
    expect(props).not.toHaveProperty("token")
    expect(props).not.toHaveProperty("projectId")
    expect(JSON.stringify(config)).not.toContain("phc_")
  })

  it("passes an operator dotenv path through without reading it", () => {
    vi.stubEnv("CHIPIN_UPLOAD_SOURCEMAPS", "true")
    vi.stubEnv("CHIPIN_POSTHOG_DOTENV_FILE", ".env.posthog.local")
    const config = configFactory({ config: {} } as never)
    const plugin = posthogPlugin(config.plugins)
    expect(plugin?.[1]?.dotenvFile).toBe(".env.posthog.local")
  })
})
