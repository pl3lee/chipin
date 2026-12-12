import { networkInterfaces } from "node:os"
import { dirname, join, posix } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

import compression from "compression"
import express from "express"
import morgan from "morgan"

process.env.NODE_ENV ??= "production"
const { createRequestHandler } = await import("@react-router/express")

const webDir = dirname(fileURLToPath(import.meta.url))
const buildPath = join(webDir, "build", "server", "index.js")
const build = await import(pathToFileURL(buildPath).href)

const parsedPort =
  process.env.PORT === undefined ? Number.NaN : Number(process.env.PORT)
const port = Number.isNaN(parsedPort) ? 3000 : parsedPort

const clientDir = join(webDir, build.assetsBuildDirectory)

const app = express()
app.disable("x-powered-by")
// Only Caddy on loopback or the Docker network may set the forwarded proto and host.
app.set("trust proxy", ["loopback", "uniquelocal"])
app.use(compression())
app.use(
  posix.join(build.publicPath, "assets"),
  express.static(join(clientDir, "assets"), {
    immutable: true,
    maxAge: "1y",
  })
)
app.use(build.publicPath, express.static(clientDir))
app.use(express.static(join(webDir, "public"), { maxAge: "1h" }))
app.use(morgan("tiny"))
app.all("*", createRequestHandler({ build, mode: process.env.NODE_ENV }))

const onListen = () => {
  const address =
    process.env.HOST ||
    Object.values(networkInterfaces())
      .flat()
      .find((ip) => String(ip?.family).includes("4") && !ip?.internal)?.address
  console.log(
    address
      ? `[web] http://localhost:${port} (http://${address}:${port})`
      : `[web] http://localhost:${port}`
  )
}

const server = process.env.HOST
  ? app.listen(port, process.env.HOST, onListen)
  : app.listen(port, onListen)

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => server.close(console.error))
}
