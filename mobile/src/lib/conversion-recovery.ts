import { CryptoDigestAlgorithm, digestStringAsync } from "expo-crypto"
import * as SecureStore from "expo-secure-store"

export type ConversionRecoveryScope = readonly [
  "conversion-recovery",
  origin: string,
  viewerId: string,
  kind: "group" | "direct",
  scopeId: string,
]

const activeScopes = new Set<string>()
const currencyCode = /^[A-Z]{3}$/

const storageKey = async (scope: ConversionRecoveryScope) =>
  `conversion-recovery.${await digestStringAsync(
    CryptoDigestAlgorithm.SHA256,
    JSON.stringify(scope)
  )}`

export async function readConversionRecovery(scope: ConversionRecoveryScope) {
  const target = await SecureStore.getItemAsync(await storageKey(scope))
  if (target !== null && !currencyCode.test(target)) {
    throw new Error("Invalid saved conversion target.")
  }
  return target
}

// The caller holds the scope lock until it has handled the write outcome.
export async function beginConversionRecovery(
  scope: ConversionRecoveryScope,
  target: string
) {
  if (!currencyCode.test(target)) {
    throw new Error("Invalid conversion target.")
  }
  const existing = await readConversionRecovery(scope)
  if (existing === null) {
    await SecureStore.setItemAsync(await storageKey(scope), target)
  }
  return existing
}

export async function clearConversionRecovery(scope: ConversionRecoveryScope) {
  await SecureStore.deleteItemAsync(await storageKey(scope))
}

export async function withConversionRecovery(
  scope: ConversionRecoveryScope,
  operation: () => Promise<void>
) {
  const id = JSON.stringify(scope)
  if (activeScopes.has(id)) {
    return
  }
  activeScopes.add(id)
  try {
    await operation()
  } finally {
    activeScopes.delete(id)
  }
}
