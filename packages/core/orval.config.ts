import { defineConfig } from "orval"

const config = {
  api: {
    input: {
      target: "../../api/openapi/openapi.json",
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
