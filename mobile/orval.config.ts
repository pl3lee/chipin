import { defineConfig } from "orval"

const config = {
  api: {
    input: {
      target: "../api/openapi/openapi.json",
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
        query: {
          useMutation: true,
          useQuery: true,
        },
      },
    },
  },
}

export default defineConfig(config as never)
