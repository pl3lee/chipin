// The store policies are the official site's pages, so the app opens
// getchipin.app even when the person signed in to a self-hosted server.
export const officialSite = "https://getchipin.app"

export type LegalPage = "privacy" | "support" | "terms"

const legalPaths: Record<LegalPage, string> = {
  privacy: "/privacy",
  support: "/support",
  terms: "/terms",
}

export const legalUrl = (page: LegalPage): string =>
  `${officialSite}${legalPaths[page]}`
