import { defineConfig } from "@playwright/test"

export default defineConfig({
  forbidOnly: true,
  globalSetup: "../global-setup.ts",
  outputDir: "./.output",
  reporter: "list",
  testDir: ".",
  testMatch: "explore.ts",
  timeout: 0,
  workers: 1,
})
