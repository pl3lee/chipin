import { defineConfig } from "orval"

import { transformer } from "../packages/core/orval-binary-transformer"

const config = {
  api: {
    input: {
      target: "../api/openapi/openapi.json",
      override: { transformer },
    },
    output: {
      clean: false,
      client: "react-query",
      httpClient: "fetch",
      mode: "single",
      target: "./src/generated/api/client.ts",
      schemas: "../packages/core/src/generated/model",
      formatter: "biome",
      override: {
        mutator: {
          path: "./src/api/mutator.ts",
          name: "customFetch",
        },
      },
    },
  },
}

export default defineConfig(config as never)
