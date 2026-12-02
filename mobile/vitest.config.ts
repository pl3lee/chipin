import { fileURLToPath } from "node:url"

import { defineConfig } from "vitest/config"

// The app resolves "@/" through tsconfig; vitest needs the same answer so a
// module under test can import its neighbours the way the app does.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
})
