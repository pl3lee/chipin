#!/usr/bin/env node

import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

const listingFile = fileURLToPath(
  new URL("../store/listing.md", import.meta.url)
)
const lines = readFileSync(listingFile, "utf8").split("\n")

// https://developer.apple.com/help/app-store-connect/reference/platform-version-information/
const REQUIRED = new Map([
  ["App name", "characters"],
  ["Subtitle", "characters"],
  ["Promotional text", "characters"],
  ["Keywords", "bytes"],
  ["Short description", "characters"],
  ["Full description", "characters"],
])

const BACKTICK = String.fromCharCode(96)
const FENCE = BACKTICK.repeat(3)
const HEADING =
  /^## (?<label>[^(]+) \((?<count>\d+) of (?<limit>\d+) (?<unit>characters|bytes)\)$/

const failures = []
const fields = new Map()

const readBlock = (from) => {
  let index = from
  while (index < lines.length && lines[index].trim() !== `${FENCE}text`) {
    index += 1
  }
  if (index === lines.length) {
    return null
  }
  const body = []
  index += 1
  while (index < lines.length && lines[index].trim() !== FENCE) {
    body.push(lines[index])
    index += 1
  }
  if (index === lines.length) {
    return null
  }

  return body.join("\n")
}

for (const [index, line] of lines.entries()) {
  const match = HEADING.exec(line)
  if (!match) {
    continue
  }
  const label = match.groups.label.trim()
  const body = readBlock(index + 1)
  if (body === null) {
    failures.push(`${label} has no text block under it`)
    continue
  }

  const unit = match.groups.unit
  const count =
    unit === "bytes" ? Buffer.byteLength(body, "utf8") : [...body].length
  const declared = Number(match.groups.count)
  const limit = Number(match.groups.limit)

  fields.set(label, count)

  if (count !== declared) {
    failures.push(`${label} reads ${count} ${unit}, and it says ${declared}`)
  }
  if (count > limit) {
    failures.push(`${label} is ${count} ${unit}, over the ${limit} limit`)
  }
  if (label === "Keywords") {
    const short = body
      .split(",")
      .map((word) => word.trim())
      .filter((word) => word !== "" && [...word].length <= 2)
    if (short.length > 0) {
      failures.push(
        `Keywords: ${short.join(", ")} is a keyword of two characters or fewer, and Apple wants more than two`
      )
    }
  }
  if (body.includes("\t")) {
    failures.push(`${label} holds a tab, and a store field is plain text`)
  }
}

for (const label of REQUIRED.keys()) {
  if (!fields.has(label)) {
    failures.push(`${label} is missing`)
  }
}

if (failures.length > 0) {
  for (const message of failures) {
    console.error(`store-listing: ${message}`)
  }
  process.exit(1)
}

for (const [label, count] of fields) {
  console.log(`store-listing: ${label}, ${count} counted`)
}
