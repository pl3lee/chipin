#!/usr/bin/env node
// Checks the images CI never builds: every PNG the renderer writes, the size its
// destination demands, and whether it carries an alpha channel. The App Store
// refuses an icon with one and Google Play wants a 24-bit feature graphic, so a
// pixel of transparency here is a rejected upload, not a cosmetic difference.
//
//   pnpm --filter mobile store:check

import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import {
  APP_STORE_PHONE_SIZES,
  APP_STORE_REQUIRED_PHONE_SIZES,
  APP_STORE_SCREENSHOT_LIMITS,
  SCREENSHOT_LIMITS,
  TARGETS,
} from "./image-targets.mjs"
import { pngInfo } from "./png.mjs"

const appDir = fileURLToPath(new URL("../", import.meta.url))

const failures = []

const fail = (message) => {
  failures.push(message)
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
  if (target.opaque && info.alpha) {
    fail(`${target.output} has an alpha channel, and it must be opaque`)
  }
  if (!target.opaque && !info.alpha) {
    fail(
      `${target.output} has no alpha channel, and its background must show through`
    )
  }
  if (target.maxBytes !== undefined && buffer.length > target.maxBytes) {
    fail(
      `${target.output} is ${buffer.length} bytes, over the ${target.maxBytes} byte limit`
    )
  }
}

// The phone screenshots of the Play listing.
const screenshotDir = join(appDir, SCREENSHOT_LIMITS.dir)
const screenshots = existsSync(screenshotDir)
  ? readdirSync(screenshotDir)
      .filter((name) => name.endsWith(".png"))
      .sort()
  : []

if (
  screenshots.length < SCREENSHOT_LIMITS.min ||
  screenshots.length > SCREENSHOT_LIMITS.max
) {
  fail(
    `${SCREENSHOT_LIMITS.dir} holds ${screenshots.length} PNG files, and Google Play takes ${SCREENSHOT_LIMITS.min} to ${SCREENSHOT_LIMITS.max}`
  )
}

for (const name of screenshots) {
  const file = join(screenshotDir, name)
  const buffer = readFileSync(file)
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

// The iPhone screenshots a person takes from a TestFlight build. The folder is
// absent until they take them, so its absence is not a failure; a file in it
// that Apple would refuse is.
const iphoneDir = join(appDir, APP_STORE_SCREENSHOT_LIMITS.dir)
const iphone = existsSync(iphoneDir)
  ? readdirSync(iphoneDir)
      .filter((name) => name.endsWith(".png"))
      .sort()
  : []

if (
  iphone.length > 0 &&
  (iphone.length < APP_STORE_SCREENSHOT_LIMITS.min ||
    iphone.length > APP_STORE_SCREENSHOT_LIMITS.max)
) {
  fail(
    `${APP_STORE_SCREENSHOT_LIMITS.dir} holds ${iphone.length} PNG files, and the App Store takes ${APP_STORE_SCREENSHOT_LIMITS.min} to ${APP_STORE_SCREENSHOT_LIMITS.max}`
  )
}

const sizes = (list) => list.map(([width, height]) => `${width}x${height}`)

for (const name of iphone) {
  const info = pngInfo(readFileSync(join(iphoneDir, name)))
  const size = APP_STORE_PHONE_SIZES.some(
    ([width, height]) => info.width === width && info.height === height
  )
  if (!size) {
    fail(
      `${name} is ${info.width}x${info.height}, and the App Store accepts ${sizes(APP_STORE_PHONE_SIZES).join(", ")}`
    )
  }
  if (info.alpha) {
    fail(`${name} has an alpha channel, and a store screenshot must be opaque`)
  }
}

const required = iphone.some((name) => {
  const info = pngInfo(readFileSync(join(iphoneDir, name)))
  return APP_STORE_REQUIRED_PHONE_SIZES.some(
    ([width, height]) => info.width === width && info.height === height
  )
})
if (iphone.length > 0 && !required) {
  fail(
    `${APP_STORE_SCREENSHOT_LIMITS.dir} holds no ${sizes(APP_STORE_REQUIRED_PHONE_SIZES).join(" or ")} picture, and Apple requires the iPhone with Dynamic Island (medium display) size`
  )
}

if (failures.length > 0) {
  for (const message of failures) {
    console.error(`store-assets: ${message}`)
  }
  process.exit(1)
}

console.log(
  `store-assets: ${TARGETS.length} images, ${screenshots.length} Play screenshots and ${iphone.length} iPhone screenshots match their limits`
)
