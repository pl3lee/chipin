import { defineTransformer } from "orval"

type JsonObject = Record<string, unknown>

const isRecord = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value)

// Orval 8 converts format: binary to contentMediaType but leaves
// contentEncoding: binary, which blocks its binary detection; drop it so
// multipart file parts are typed Blob | File instead of string.
// https://github.com/orval-labs/orval/issues/4157
const dropBinaryContentEncoding = (node: unknown): void => {
  if (Array.isArray(node)) {
    for (const item of node) dropBinaryContentEncoding(item)
    return
  }
  if (!isRecord(node)) return
  if (node.format === "binary" && node.contentEncoding === "binary") {
    delete node.contentEncoding
  }
  for (const value of Object.values(node)) dropBinaryContentEncoding(value)
}

export const transformer = defineTransformer((spec) => {
  dropBinaryContentEncoding(spec)
  return spec
})
