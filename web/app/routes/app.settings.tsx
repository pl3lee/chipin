import { ArrowLeftRight, Bot, Repeat, UserRound } from "lucide-react"
import type { LoaderFunctionArgs } from "react-router"
import {
  data,
  useLoaderData,
  useRouteLoaderData,
  useSearchParams,
} from "react-router"

import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs"
import { LegalLinks } from "~/features/legal/legal-links"
import { AgentsTab } from "~/features/settings/agents-tab"
import { BlockedPeopleSection } from "~/features/settings/blocked-people-section"
import { DeleteAccountSection } from "~/features/settings/delete-account-section"
import { ImportExportTab } from "~/features/settings/import-export-tab"
import { ProfileTab } from "~/features/settings/profile-tab"
import { RecurringTab } from "~/features/settings/recurring-tab"
import { SignInMethodsSection } from "~/features/settings/sign-in-methods-section"
import { requireUser } from "~/lib/auth.server"
import type { Route } from "../+types/root"

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { headers, user } = await requireUser(request)

  return data(
    {
      me: user,
      origin: new URL(request.url).origin,
    },
    { headers }
  )
}

type SettingsTab = "agents" | "import" | "profile" | "recurring"

const TABS: readonly SettingsTab[] = [
  "agents",
  "import",
  "profile",
  "recurring",
]

const parseTab = (value: string | null): SettingsTab => {
  const match = TABS.find((tab) => tab === value)
  return match ?? "profile"
}

export default function SettingsRoute() {
  const { me, origin } = useLoaderData<typeof loader>()
  const telemetry =
    useRouteLoaderData<Route.ComponentProps["loaderData"]>("root")?.telemetry ??
    null
  const [searchParams, setSearchParams] = useSearchParams()
  const activeTab = parseTab(searchParams.get("tab"))

  return (
    <div className="wrap-anywhere min-w-0 py-6 lg:py-8">
      <h1 className="font-heading font-semibold text-3xl tracking-tight sm:text-4xl">
        Settings
      </h1>

      <Tabs
        className="mt-6"
        onValueChange={(value) => {
          const next = new URLSearchParams(searchParams)
          if (value === "profile") {
            next.delete("tab")
          } else {
            next.set("tab", value)
          }
          setSearchParams(next, { replace: true })
        }}
        value={activeTab}
      >
        <TabsList
          aria-label="Settings sections"
          className="w-full flex-wrap justify-start overflow-visible sm:w-fit [&_[data-slot=tabs-trigger]]:h-auto [&_[data-slot=tabs-trigger]]:min-h-11 [&_[data-slot=tabs-trigger]]:max-w-full [&_[data-slot=tabs-trigger]]:whitespace-normal"
        >
          <TabsTrigger value="profile">
            <UserRound className="hidden min-[480px]:block" />
            Profile
          </TabsTrigger>
          <TabsTrigger value="agents">
            <Bot className="hidden min-[480px]:block" />
            Agents
          </TabsTrigger>
          <TabsTrigger value="import">
            <ArrowLeftRight className="hidden min-[480px]:block" />
            Import &amp; export
          </TabsTrigger>
          <TabsTrigger value="recurring">
            <Repeat className="hidden min-[480px]:block" />
            Recurring
          </TabsTrigger>
        </TabsList>
        <TabsContent className="mt-6 min-w-0" value="profile">
          <ProfileTab me={me} telemetry={telemetry} />
          <SignInMethodsSection />
          <BlockedPeopleSection />
          <DeleteAccountSection />
        </TabsContent>
        <TabsContent className="mt-6" value="agents">
          <AgentsTab origin={origin} />
        </TabsContent>
        <TabsContent className="mt-6" value="import">
          <ImportExportTab />
        </TabsContent>
        <TabsContent className="mt-6" value="recurring">
          <RecurringTab />
        </TabsContent>
      </Tabs>

      <footer className="mt-10 border-border border-t pt-4">
        <LegalLinks />
      </footer>
    </div>
  )
}
