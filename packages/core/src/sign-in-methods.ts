const providerLabels: Record<string, string> = {
  apple: "Apple",
  email: "Email",
  google: "Google",
}

export const signInProviderLabel = (provider: string): string =>
  providerLabels[provider] ?? provider

export const ONLY_SIGN_IN_METHOD_PILL = "Connected · your only sign-in method"

export const onlySignInMethodReason = (provider: string): string =>
  `Connect another method before you can disconnect ${signInProviderLabel(provider)}.`

export const disconnectSignInMethodTitle = (provider: string): string =>
  `Disconnect ${signInProviderLabel(provider)}?`

export const disconnectSignInMethodDescription = (
  connectedCount: number
): string =>
  connectedCount > 1
    ? "You can connect it again later. Your sessions stay signed in, and a new sign-in needs one of your other methods."
    : "You can connect it again later. Your sessions stay signed in."

export const signInConnectUnavailableMessage = (provider: string): string =>
  `${signInProviderLabel(provider)} sign-in is not set up on this server.`

export const SIGN_IN_BROWSER_OPEN_FAILED_MESSAGE =
  "Could not open a browser on this phone. Try again."

export const resolveSignInConnectUrl = (
  startUrl: string,
  baseUrl: string
): string | null => {
  try {
    const resolved = baseUrl ? new URL(startUrl, baseUrl) : new URL(startUrl)
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
      return null
    }
    return resolved.toString()
  } catch {
    return null
  }
}
