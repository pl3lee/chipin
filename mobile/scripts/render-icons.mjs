#!/usr/bin/env node

import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { TARGETS } from "./image-targets.mjs"
import { pngInfo, readPng, toRgb, writeRgbPng } from "./png.mjs"
import { appDir, renderSvg } from "./svg-png.mjs"

for (const target of TARGETS) {
  const svg = readFileSync(join(appDir, target.source), "utf8")
  const rendered = renderSvg(svg, target)
  const png =
    target.alpha === "none" ? writeRgbPng(toRgb(readPng(rendered))) : rendered
  writeFileSync(join(appDir, target.output), png)
  const info = pngInfo(png)
  console.log(
    `${target.output}: ${info.width}x${info.height}, colour type ${info.colorType}, ${png.length} bytes`
  )
}
