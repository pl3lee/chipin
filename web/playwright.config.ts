import { defineConfig, devices } from "@playwright/test"

import { e2eEnv } from "./e2e/support/env"

export default defineConfig({
  expect: { timeout: 15_000 },
  forbidOnly: true,
  fullyParallel: false,
  globalSetup: "./e2e/global-setup.ts",
  outputDir: "./e2e/.output",
  projects: [
    {
      grepInvert: /@mobile/,
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { height: 1000, width: 1440 },
      },
    },
    {
      grepInvert: /@mobile/,
      name: "webkit",
      use: {
        ...devices["Desktop Safari"],
        viewport: { height: 1000, width: 1440 },
      },
    },
    {
      grep: /@mobile/,
      name: "mobile-chromium",
      use: { ...devices["Pixel 5"] },
    },
  ],
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: "playwright-report" }],
  ],
  retries: process.env.CI ? 1 : 0,
  testDir: "./e2e",
  timeout: 60_000,
  use: {
    baseURL: e2eEnv.webUrl,
    locale: "en-US",
    screenshot: "only-on-failure",
    timezoneId: "UTC",
    trace: "retain-on-failure",
  },
  workers: 1,
})
