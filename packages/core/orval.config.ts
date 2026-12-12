import { defineConfig } from "orval"

import { transformer } from "./orval-binary-transformer"

const config = {
  api: {
    input: {
      target: "../../api/openapi/openapi.json",
      override: { transformer },
    },
    output: {
      clean: true,
      client: "fetch",
      httpClient: "fetch",
      mode: "single",
      target: "./src/generated/client.ts",
      schemas: "./src/generated/model",
      formatter: "biome",
    },
  },
}

export default defineConfig(config as never)
