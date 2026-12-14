export type LoadSection = "expenses" | "balances" | "totals"

export function sectionLoadError(section: LoadSection): {
  title: string
  body: string | null
} {
  switch (section) {
    case "balances":
      return {
        title: "Couldn't load balances.",
        body: "Your balances are unchanged.",
      }
    case "totals":
      return { title: "Couldn't load totals.", body: null }
    case "expenses":
      return { title: "Couldn't load expenses.", body: null }
  }
}
