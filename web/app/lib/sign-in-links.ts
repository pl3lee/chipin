export type SignInProvider = "google" | "apple"

// Both provider starts read the same return path and invite from the query.
// Building the link in one place keeps an invite from surviving on one button
// but disappearing on the other.
export const signInPath = (
  provider: SignInProvider,
  returnTo?: string | null,
  invite?: string | null
): string => {
  const search = new URLSearchParams()
  if (returnTo) {
    search.set("return_to", returnTo)
  }
  if (invite) {
    search.set("invite", invite)
  }

  const query = search.toString()
  return query ? `/auth/${provider}/start?${query}` : `/auth/${provider}/start`
}
