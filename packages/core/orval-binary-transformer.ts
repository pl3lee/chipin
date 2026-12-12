import { defineTransformer } from "orval"

type JsonObject = Record<string, unknown>

const isRecord = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value)

// Orval 8 converts format: binary to contentMediaType but leaves
// contentEncoding: binary, which blocks its binary detection; drop it so
// multipart file parts are typed Blob | File instead of string. Orval 8
// also reads an encoding contentType of text/plain on a plain string
// field as a text file and wraps it in a Blob; drop it so such fields
// stay plain string form values.
// https://github.com/orval-labs/orval/blob/v8.53.0/packages/core/src/getters/scalar.ts#L350-L365
// https://github.com/orval-labs/orval/blob/v8.53.0/packages/core/src/utils/content-type.ts#L164-L193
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

const dropTextPlainEncoding = (node: unknown): void => {
  if (Array.isArray(node)) {
    for (const item of node) dropTextPlainEncoding(item)
    return
  }
  if (!isRecord(node)) return
  const encoding: unknown = node.encoding
  const schema: unknown = node.schema
  if (isRecord(encoding) && isRecord(schema) && isRecord(schema.properties)) {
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
  for (const value of Object.values(node)) dropTextPlainEncoding(value)
}

export const transformer = defineTransformer((spec) => {
  dropBinaryContentEncoding(spec)
  dropTextPlainEncoding(spec)
  return spec
})
