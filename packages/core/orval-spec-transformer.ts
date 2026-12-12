import { defineTransformer } from "orval"

type JsonObject = Record<string, unknown>

const isRecord = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const walk = (node: unknown, visit: (record: JsonObject) => void): void => {
  if (Array.isArray(node)) {
    for (const item of node) walk(item, visit)
    return
  }
  if (!isRecord(node)) return
  visit(node)
  for (const value of Object.values(node)) walk(value, visit)
}

// The API's Huma-generated spec carries contentEncoding: binary alongside
// format: binary, which blocks Orval 8 binary detection after it converts
// format to contentMediaType; drop it so file parts type as Blob | File.
// https://github.com/orval-labs/orval/blob/v8.53.0/packages/core/src/getters/scalar.ts#L350-L365
const dropBinaryContentEncoding = (node: JsonObject): void => {
  if (node.format === "binary" && node.contentEncoding === "binary") {
    delete node.contentEncoding
  }
}

// Orval 8 reads encoding contentType text/plain on a plain string field as
// a text file and wraps it in a Blob. This assumes no multipart part here
// is a real text file, so drop it and keep such fields plain string values.
// https://github.com/orval-labs/orval/blob/v8.53.0/packages/core/src/utils/content-type.ts#L164-L193
const dropTextPlainEncoding = (node: JsonObject): void => {
  const encoding: unknown = node.encoding
  const schema: unknown = node.schema
  if (
    !isRecord(encoding) ||
    !isRecord(schema) ||
    !isRecord(schema.properties)
  ) {
    return
  }
  for (const [key, partEncoding] of Object.entries(encoding)) {
    const property: unknown = schema.properties[key]
    if (
      isRecord(partEncoding) &&
      partEncoding.contentType === "text/plain" &&
      isRecord(property) &&
      property.type === "string" &&
      property.format !== "binary" &&
      property.contentEncoding !== "binary"
    ) {
      delete partEncoding.contentType
    }
  }
}

export const transformer = defineTransformer((spec) => {
  walk(spec, dropBinaryContentEncoding)
  walk(spec, dropTextPlainEncoding)
  return spec
})
