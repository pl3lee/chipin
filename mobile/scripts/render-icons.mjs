#!/usr/bin/env node
// Renders every store image from the SVG sources beside them: the app icons and
// splash screens in assets/src for the native projects, and the two Google Play
// images in store/src. Run it after editing a source SVG:
//
//   pnpm --filter mobile assets:render
//
// The output is a pure function of the sources and the pinned renderer, so a
// second run writes the same bytes.

import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { Resvg } from "@resvg/resvg-js"

import { TARGETS } from "./image-targets.mjs"
import { pngInfo, readPng, toRgb, writeRgbPng } from "./png.mjs"

const appDir = fileURLToPath(new URL("../", import.meta.url))

// The wordmarks in the store images use the app's own faces, loaded from the
// Expo font packages the app already depends on.
const FONT_FILES = [
  "node_modules/@expo-google-fonts/bricolage-grotesque/600SemiBold/BricolageGrotesque_600SemiBold.ttf",
  "node_modules/@expo-google-fonts/geist/400Regular/Geist_400Regular.ttf",
].map((file) => join(appDir, file))

const render = (target) => {
  const svg = readFileSync(join(appDir, target.source), "utf8")
  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: target.width },
    font: { fontFiles: FONT_FILES, loadSystemFonts: false },
  })
  const rendered = resvg.render()
  const width = rendered.width
  const height = rendered.height
  if (width !== target.width || height !== target.height) {
    throw new Error(
      `${target.source} renders at ${width}x${height}, not ${target.width}x${target.height}`
    )
  }

  if (!target.opaque) {
    return rendered.asPng()
  }

  return writeRgbPng(toRgb(readPng(rendered.asPng())))
}

for (const target of TARGETS) {
  const png = render(target)
  writeFileSync(join(appDir, target.output), png)
  const info = pngInfo(png)
  const alpha = info.alpha ? "alpha" : "no alpha"
  console.log(
    `${target.output}: ${info.width}x${info.height}, ${alpha}, ${png.length} bytes`
  )
}
