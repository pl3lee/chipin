export const isSameSiteEmailRequest = (request: Request): boolean => {
  const fetchSite = request.headers.get("Sec-Fetch-Site")
  if (fetchSite !== null) return fetchSite === "same-origin"
  const origin = request.headers.get("Origin")
  return origin === null || origin === new URL(request.url).origin
}
