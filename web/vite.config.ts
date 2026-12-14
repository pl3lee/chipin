import { reactRouter } from "@react-router/dev/vite"
import tailwindcss from "@tailwindcss/vite"
import { defineConfig } from "vite"
import tsconfigPaths from "vite-tsconfig-paths"

const uploadSourceMaps = process.env.CHIPIN_WEB_SOURCEMAPS === "1"

export default defineConfig({
  plugins: [tailwindcss(), reactRouter(), tsconfigPaths()],
  environments: {
    client: {
      build: {
        sourcemap: uploadSourceMaps,
      },
    },
  },
})
