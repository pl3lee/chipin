#!/usr/bin/env node

import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import {
  APP_STORE_SCREENSHOT_LIMITS,
  APP_STORE_SCREENSHOT_SETS,
  SCREENSHOT_LIMITS,
  TARGETS,
} from "./image-targets.mjs"
import { pngInfo, readPng } from "./png.mjs"

const appDir = fileURLToPath(new URL("../", import.meta.url))

const failures = []

const fail = (message) => {
  failures.push(message)
}

const sizes = (list) => list.map(([width, height]) => `${width}x${height}`)

const pngFiles = (dir) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((name) => name.endsWith(".png"))
        .sort()
    : []

const transparentPixels = ({ width, height, channels, pixels }) => {
  let count = 0
  for (let i = 0; i < width * height; i += 1) {
    if (pixels[i * channels + 3] !== 255) {
      count += 1
    }
  }

  return count
}

const pixelsOutsideCircle = ({ width, height, channels, pixels }, radius) => {
  const centre = width / 2
  let count = 0
  for (let i = 0; i < width * height; i += 1) {
    if (pixels[i * channels + 3] === 0) {
      continue
    }
    const x = (i % width) + 0.5 - centre
    const y = Math.floor(i / width) + 0.5 - centre
    if (Math.hypot(x, y) > radius) {
      count += 1
    }
  }

  return count
}

for (const target of TARGETS) {
  const file = join(appDir, target.output)
  const source = join(appDir, target.source)

  if (!existsSync(source)) {
    fail(`the source ${target.source} is missing`)
    continue
  }
  if (!existsSync(file)) {
    fail(`${target.output} is missing; run pnpm --filter mobile assets:render`)
    continue
  }

  const buffer = readFileSync(file)
  const info = pngInfo(buffer)

  if (info.width !== target.width || info.height !== target.height) {
    fail(
      `${target.output} is ${info.width}x${info.height}, and it must be ${target.width}x${target.height}`
    )
  }
  if (target.alpha === "none" && info.alpha) {
    fail(`${target.output} has an alpha channel, and it must be opaque`)
  }
  if (target.alpha === "present" && !info.alpha) {
    fail(
      `${target.output} has no alpha channel, and its background must show through`
    )
  }
  if (target.alpha === "opaque") {
    if (info.colorType !== 6) {
      fail(
        `${target.output} is PNG colour type ${info.colorType}, and Google Play asks for a 32-bit PNG with alpha (type 6)`
      )
    } else {
      const transparent = transparentPixels(readPng(buffer))
      if (transparent > 0) {
        fail(
          `${target.output} has ${transparent} pixels that are not solid, and Google Play's icon asks for alpha that is fully opaque`
        )
      }
    }
  }
  if (target.maxBytes !== undefined && buffer.length > target.maxBytes) {
    fail(
      `${target.output} is ${buffer.length} bytes, over the ${target.maxBytes} byte limit`
    )
  }
  if (target.safeCircle !== undefined) {
    const outside = pixelsOutsideCircle(readPng(buffer), target.safeCircle)
    if (outside > 0) {
      fail(
        `${target.output} has ${outside} pixels outside the 66 dp safe circle, at radius ${target.safeCircle} of ${target.width}, and a round launcher cuts them`
      )
    }
  }
}

const screenshotDir = join(appDir, SCREENSHOT_LIMITS.dir)
const screenshots = pngFiles(screenshotDir)

if (
  screenshots.length < SCREENSHOT_LIMITS.min ||
  screenshots.length > SCREENSHOT_LIMITS.max
) {
  fail(
    `${SCREENSHOT_LIMITS.dir} holds ${screenshots.length} PNG files, and Google Play takes ${SCREENSHOT_LIMITS.min} to ${SCREENSHOT_LIMITS.max}`
  )
}

for (const name of screenshots) {
  const buffer = readFileSync(join(screenshotDir, name))
  if (buffer.length > SCREENSHOT_LIMITS.maxBytes) {
    fail(`${name} is larger than ${SCREENSHOT_LIMITS.maxBytes} bytes`)
    continue
  }
  const info = pngInfo(buffer)
  const shortest = Math.min(info.width, info.height)
  const longest = Math.max(info.width, info.height)
  if (shortest < SCREENSHOT_LIMITS.minSide) {
    fail(
      `${name} is ${shortest} px on its shortest side, under ${SCREENSHOT_LIMITS.minSide}`
    )
  }
  if (longest > SCREENSHOT_LIMITS.maxSide) {
    fail(
      `${name} is ${longest} px on its longest side, over ${SCREENSHOT_LIMITS.maxSide}`
    )
  }
  if (longest / shortest > SCREENSHOT_LIMITS.aspect) {
    fail(
      `${name} is ${Math.round((longest / shortest) * 100) / 100} to 1, and Google Play accepts at most ${SCREENSHOT_LIMITS.aspect} to 1`
    )
  }
  if (info.alpha) {
    fail(`${name} has an alpha channel, and a store screenshot must be opaque`)
  }
}

const iphoneRoot = join(appDir, "store/ios")

if (existsSync(iphoneRoot)) {
  for (const name of pngFiles(iphoneRoot)) {
    fail(
      `store/ios/${name} sits outside the size folders, and Apple asks for one folder per display size`
    )
  }

  for (const set of APP_STORE_SCREENSHOT_SETS) {
    const dir = join(appDir, set.dir)
    const files = pngFiles(dir)
    if (
      files.length < APP_STORE_SCREENSHOT_LIMITS.min ||
      files.length > APP_STORE_SCREENSHOT_LIMITS.max
    ) {
      fail(
        `${set.dir} holds ${files.length} PNG files, and the App Store takes ${APP_STORE_SCREENSHOT_LIMITS.min} to ${APP_STORE_SCREENSHOT_LIMITS.max} per size`
      )
    }
    for (const name of files) {
      const info = pngInfo(readFileSync(join(dir, name)))
      const accepted = set.sizes.some(
        ([width, height]) => info.width === width && info.height === height
      )
      if (!accepted) {
        fail(
          `${set.dir}/${name} is ${info.width}x${info.height}, and this folder takes ${sizes(set.sizes).join(", ")}`
        )
      }
      if (info.alpha) {
        fail(
          `${set.dir}/${name} has an alpha channel, and a store screenshot must be opaque`
        )
      }
    }
  }
}

if (failures.length > 0) {
  for (const message of failures) {
    console.error(`store-assets: ${message}`)
  }
  process.exit(1)
}

console.log(
  `store-assets: ${TARGETS.length} images and ${screenshots.length} Play screenshots match their limits`
)
