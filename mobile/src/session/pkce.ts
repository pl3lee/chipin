import * as Crypto from "expo-crypto"

const toHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")

const base64Url = (base64: string): string =>
  base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "")

export type PkcePair = {
  challenge: string
  verifier: string
}

export const createPkcePair = async (): Promise<PkcePair> => {
  const verifier = toHex(Crypto.getRandomBytes(32))
  const digest = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    verifier,
    { encoding: Crypto.CryptoEncoding.BASE64 }
  )

  return { challenge: base64Url(digest), verifier }
}

export const createState = (): string => toHex(Crypto.getRandomBytes(16))
