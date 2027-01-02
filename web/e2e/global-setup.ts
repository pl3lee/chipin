import { e2eEnv } from "./support/env"
import {
  requireCurrentWebBuild,
  resetSeed,
  waitForStack,
} from "./support/harness"

export default async function globalSetup() {
  await waitForStack()
  await requireCurrentWebBuild()
  await resetSeed()
  console.log(`e2e: web ${e2eEnv.webUrl}, api ${e2eEnv.apiUrl}`)
}
