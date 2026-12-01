// Reads and writes the PNG files the icon pipeline produces. resvg renders
// every SVG as 8-bit RGBA, and the App Store icon must carry no alpha channel,
// so the renderer re-encodes that one as 8-bit RGB. Everything else is copied
// through unchanged.

import { deflateSync, inflateSync } from "node:zlib"

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

const CHANNELS = new Map([
  [0, 1],
  [2, 3],
  [4, 2],
  [6, 4],
])

const CRC_TABLE = (() => {
  const table = new Int32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[n] = c
  }
  return table
})()

const crc32 = (buffer) => {
  let crc = -1
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ -1) >>> 0
}

const chunk = (type, data) => {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, "ascii"), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

export const pngInfo = (buffer) => {
  if (!buffer.subarray(0, 8).equals(SIGNATURE)) {
    throw new Error("not a PNG file")
  }
  const width = buffer.readUInt32BE(16)
  const height = buffer.readUInt32BE(20)
  const bitDepth = buffer[24]
  const colorType = buffer[25]
  const interlace = buffer[28]
  // The tRNS chunk is the other way a PNG carries transparency.
  let transparency = false
  let pos = 8
  while (pos + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(pos)
    const type = buffer.toString("ascii", pos + 4, pos + 8)
    if (type === "tRNS") {
      transparency = true
    }
    if (type === "IEND") {
      break
    }
    pos += 12 + length
  }
  return {
    width,
    height,
    bitDepth,
    colorType,
    interlace,
    alpha: colorType === 4 || colorType === 6 || transparency,
  }
}

export const readPng = (buffer) => {
  const info = pngInfo(buffer)
  if (info.bitDepth !== 8 || info.interlace !== 0) {
    throw new Error(
      `only 8-bit, non-interlaced PNG files are supported (${info.bitDepth} bpp, interlace ${info.interlace})`
    )
  }
  const channels = CHANNELS.get(info.colorType)
  if (channels === undefined) {
    throw new Error(`unsupported PNG colour type ${info.colorType}`)
  }

  const data = []
  let palette = null
  let pos = 8
  while (pos + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(pos)
    const type = buffer.toString("ascii", pos + 4, pos + 8)
    const body = buffer.subarray(pos + 8, pos + 8 + length)
    if (type === "IDAT") {
      data.push(body)
    }
    if (type === "PLTE") {
      palette = body
    }
    if (type === "IEND") {
      break
    }
    pos += 12 + length
  }
  if (palette !== null) {
    throw new Error("palette PNG files are not supported")
  }

  const raw = inflateSync(Buffer.concat(data))
  const stride = info.width * channels
  const pixels = Buffer.alloc(info.height * stride)
  let previous = Buffer.alloc(stride)
  for (let y = 0; y < info.height; y += 1) {
    const filter = raw[y * (stride + 1)]
    const line = Buffer.from(
      raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    )
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? line[x - channels] : 0
      const up = previous[x]
      const corner = x >= channels ? previous[x - channels] : 0
      let value = line[x]
      if (filter === 1) {
        value += left
      } else if (filter === 2) {
        value += up
      } else if (filter === 3) {
        value += (left + up) >> 1
      } else if (filter === 4) {
        const estimate = left + up - corner
        const toLeft = Math.abs(estimate - left)
        const toUp = Math.abs(estimate - up)
        const toCorner = Math.abs(estimate - corner)
        value +=
          toLeft <= toUp && toLeft <= toCorner
            ? left
            : toUp <= toCorner
              ? up
              : corner
      }
      line[x] = value & 0xff
    }
    line.copy(pixels, y * stride)
    previous = line
  }

  return { ...info, channels, pixels }
}

// Writes 8-bit RGB, which is the colour type with no alpha channel.
export const writeRgbPng = ({ width, height, pixels }) => {
  const stride = width * 3
  const rows = Buffer.alloc(height * (stride + 1))
  for (let y = 0; y < height; y += 1) {
    pixels.copy(rows, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 2
  return Buffer.concat([
    SIGNATURE,
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ])
}

// Drops the alpha channel from an RGBA image. Every pixel must already be
// opaque, so the check below is what catches a source SVG with a hole in it.
export const toRgb = ({ width, height, channels, pixels }) => {
  if (channels === 3) {
    return { width, height, pixels }
  }
  const rgb = Buffer.alloc(width * height * 3)
  for (let i = 0; i < width * height; i += 1) {
    if (pixels[i * channels + 3] !== 255) {
      throw new Error(
        `pixel ${i % width},${Math.floor(i / width)} is not opaque, so this image cannot drop its alpha channel`
      )
    }
    rgb[i * 3] = pixels[i * channels]
    rgb[i * 3 + 1] = pixels[i * channels + 1]
    rgb[i * 3 + 2] = pixels[i * channels + 2]
  }
  return { width, height, pixels: rgb }
}
