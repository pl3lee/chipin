#!/usr/bin/env node

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs"
import { join } from "node:path"

import { SCREENSHOT_SETS, SHOTS } from "./image-targets.mjs"
import { pngInfo, readPng, toRgb, writeRgbPng } from "./png.mjs"
import { appDir, renderSvg } from "./svg-png.mjs"

const INK = "#2F5D4B"
const PAPER = "#FFFDF8"
const GROUND = "#8FC7AC"
const HAIRLINE = "#E4DACA"
const TEETH = 12

const pngNames = (dir) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((name) => name.endsWith(".png"))
        .sort()
    : []

const tornEdge = (width, y, depth) => {
  const tooth = width / TEETH
  const teeth = Array.from(
    { length: TEETH },
    (_, i) =>
      `L ${(width - tooth * (i + 0.5)).toFixed(2)} ${y + depth} L ${(width - tooth * (i + 1)).toFixed(2)} ${y}`
  )

  return `M 0 0 H ${width} V ${y} ${teeth.join(" ")} Z`
}

const composition = ({ width, height, panel }, raw, caption) => {
  const unit = width / 1440
  const captionHeight = Math.round(height * 0.15)
  const panelTop = Math.round(height * 0.195)
  const wholeHeight = height - panelTop - Math.round(40 * unit)
  const panelWidth = Math.round(
    panel === "whole" ? (wholeHeight * raw.width) / raw.height : width * 0.84
  )
  const panelHeight = Math.round((panelWidth * raw.height) / raw.width)
  const panelX = Math.round((width - panelWidth) / 2)
  const radius = Math.round(44 * unit)

  return `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
  <defs><clipPath id="panel"><rect height="${panelHeight}" rx="${radius}" width="${panelWidth}" x="${panelX}" y="${panelTop}" /></clipPath></defs>
  <rect fill="${GROUND}" height="${height}" width="${width}" />
  <path d="${tornEdge(width, captionHeight, Math.round(44 * unit))}" fill="${INK}" />
  <text fill="${PAPER}" font-family="Bricolage Grotesque" font-size="${Math.round(112 * unit)}" font-weight="600" letter-spacing="${(-3 * unit).toFixed(2)}" text-anchor="middle" x="${width / 2}" y="${Math.round(captionHeight * 0.64)}">${caption}</text>
  <image clip-path="url(#panel)" height="${panelHeight}" width="${panelWidth}" x="${panelX}" xlink:href="data:image/png;base64,${raw.data}" y="${panelTop}" />
  <rect fill="none" height="${panelHeight}" rx="${radius}" stroke="${HAIRLINE}" stroke-width="${2 * unit}" width="${panelWidth}" x="${panelX}" y="${panelTop}" />
</svg>`
}

for (const set of SCREENSHOT_SETS) {
  const rawDir = join(appDir, set.raw)
  const names = pngNames(rawDir)
  if (names.length === 0 && set.optional) {
    console.log(`${set.raw}: empty, skipped`)
    continue
  }

  const expected = SHOTS.map((shot) => shot.file)
  if (names.join() !== expected.join()) {
    console.error(
      `${set.raw} holds ${names.join(", ") || "nothing"}, and it must hold ${expected.join(", ")}`
    )
    process.exit(1)
  }

  for (const shot of SHOTS) {
    const buffer = readFileSync(join(rawDir, shot.file))
    const { width, height } = pngInfo(buffer)
    if (!set.rawSizes.some(([w, h]) => w === width && h === height)) {
      console.error(
        `${set.raw}/${shot.file} is ${width}x${height}, and this folder takes ${set.rawSizes.map((size) => size.join("x")).join(", ")}`
      )
      process.exit(1)
    }

    for (const output of set.outputs) {
      const svg = composition(
        output,
        { width, height, data: buffer.toString("base64") },
        shot.caption
      )
      const png = writeRgbPng(toRgb(readPng(renderSvg(svg, output))))
      mkdirSync(join(appDir, output.dir), { recursive: true })
      writeFileSync(join(appDir, output.dir, shot.file), png)
      console.log(
        `${output.dir}/${shot.file}: ${output.width}x${output.height}, ${png.length} bytes`
      )
    }
  }
}
