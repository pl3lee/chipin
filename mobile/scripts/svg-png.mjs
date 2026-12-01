import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { Resvg } from "@resvg/resvg-js"

export const appDir = fileURLToPath(new URL("../", import.meta.url))

const FONT_FILES = [
  "bricolage-grotesque/600SemiBold/BricolageGrotesque_600SemiBold.ttf",
  "geist/400Regular/Geist_400Regular.ttf",
  "geist-mono/500Medium/GeistMono_500Medium.ttf",
].map((file) => join(appDir, "node_modules/@expo-google-fonts", file))

export const renderSvg = (svg, { width, height }) => {
  const rendered = new Resvg(svg, {
    fitTo: { mode: "width", value: width },
    font: { fontFiles: FONT_FILES, loadSystemFonts: false },
  }).render()
  if (rendered.width !== width || rendered.height !== height) {
    throw new Error(
      `the SVG renders at ${rendered.width}x${rendered.height}, not ${width}x${height}`
    )
  }

  return rendered.asPng()
}
