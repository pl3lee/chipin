import {
  Navigate,
  Outlet,
  useOutletContext,
  useParams,
  useSearchParams,
} from "react-router"

import type { GroupPageContext } from "~/features/groups/group-page"

import type { AppShellContext } from "./app-layout"

const tabRedirects: Record<string, string> = {
  balances: "balances",
  settings: "settings",
  totals: "balances",
}

export default function AppGroupLayout() {
  const { groupId } = useParams()
  const { shell } = useOutletContext<AppShellContext>()
  const [searchParams] = useSearchParams()
  const legacyTab = searchParams.get("tab")

  if (!groupId) {
    return null
  }

  const target = legacyTab ? tabRedirects[legacyTab] : undefined
  if (target) {
    return <Navigate replace to={`/app/groups/${groupId}/${target}`} />
  }

  return <Outlet context={{ groupId, shell } satisfies GroupPageContext} />
}
