export type LoadSection = "expenses" | "balances" | "totals"

export function sectionLoadError(section: LoadSection): {
  title: string
  body: string | null
} {
  switch (section) {
    case "balances":
      return {
        body: "Your balances are unchanged.",
        title: "Couldn't load balances.",
      }
    case "expenses":
      return { body: null, title: "Couldn't load expenses." }
    case "totals":
      return { body: null, title: "Couldn't load totals." }
  }
}
