import {
  Activity,
  ArrowLeftRight,
  Bot,
  ChevronsUpDown,
  House,
  LogOut,
  type LucideIcon,
  Monitor,
  Moon,
  Plus,
  Search,
  Settings,
  Sun,
  SunMoon,
  UserRound,
  UsersRound,
} from "lucide-react"
import { useTheme } from "next-themes"
import { type ReactNode, useState } from "react"
import type { LoaderFunctionArgs } from "react-router"
import {
  data,
  Form,
  Link,
  NavLink,
  Outlet,
  useLoaderData,
  useLocation,
  useMatches,
} from "react-router"

import {
  AnalyticsIdentify,
  forgetPersonAnalytics,
} from "~/components/analytics"
import { BrandLogo } from "~/components/brand-mark"
import { PersonAvatar } from "~/components/person-avatar"
import { ShortcutsDialog } from "~/components/shortcuts-dialog"
import { Button, buttonVariants } from "~/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu"
import { ExpenseDetailSheetHost } from "~/features/expense-detail/expense-detail-sheet"
import {
  ExpenseEditorProvider,
  useExpenseEditor,
} from "~/features/expense-editor/editor-context"
import {
  SettleUpProvider,
  useSettleUp,
} from "~/features/settle-up/settle-up-context"
import { DraftNavigationProvider } from "~/features/shell/draft-navigation"
import { loadShellSnapshot } from "~/features/shell/loader.server"
import {
  type ShellData,
  type ShellGroup,
  type ShellMe,
  toShellMe,
} from "~/features/shell/shell-data"
import { useGotoHotkeys } from "~/features/shell/shell-hotkeys"
import { useShellData } from "~/features/shell/use-shell"
import { useHotkeys } from "~/hooks/use-hotkeys"
import { requireUser } from "~/lib/auth.server"
import { cn } from "~/lib/utils"

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { headers, user } = await requireUser(request, {
    retryCompletion: true,
  })
  const snapshot = await loadShellSnapshot(request)

  return data({ me: user, snapshot }, { headers })
}

type ShellNavigationItem = {
  end?: boolean
  icon: LucideIcon
  label: string
  to: string
}

const navigation: readonly ShellNavigationItem[] = [
  { end: true, icon: House, label: "Home", to: "/app" },
  { icon: Activity, label: "Activity", to: "/app/activity" },
  { icon: UserRound, label: "Friends", to: "/app/friends" },
  { icon: Search, label: "Search", to: "/app/expenses" },
]

const mobileTabs: readonly ShellNavigationItem[] = [
  { end: true, icon: House, label: "Home", to: "/app" },
  { icon: UsersRound, label: "Groups", to: "/app/groups" },
  { icon: UserRound, label: "Friends", to: "/app/friends" },
  { icon: Activity, label: "Activity", to: "/app/activity" },
]

const itemClassName = (isActive: boolean) =>
  cn(
    "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors",
    isActive
      ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
      : "text-sidebar-foreground/75 hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground"
  )

function SidebarGroupLink({ group }: { group: ShellGroup }) {
  return (
    <NavLink
      className={({ isActive }) => itemClassName(isActive)}
      to={`/app/groups/${group.id}`}
    >
      <span className="truncate">{group.name}</span>
    </NavLink>
  )
}

function SidebarActionLink({
  icon: Icon,
  label,
  to,
}: {
  icon: LucideIcon
  label: string
  to: string
}) {
  return (
    <NavLink
      className="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sidebar-foreground/60 text-sm transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground"
      to={to}
    >
      <Icon className="size-4" />
      {label}
    </NavLink>
  )
}

function AccountMenu({
  compact = false,
  me,
}: {
  compact?: boolean
  me: ShellMe
}) {
  const { setTheme, theme } = useTheme()

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          compact ? (
            <button
              aria-label={`Account: ${me.name}`}
              className="grid size-[44px] shrink-0 place-items-center rounded-full transition-opacity hover:opacity-80 focus-visible:outline-2"
              type="button"
            />
          ) : (
            <button
              aria-label={`Account: ${me.name}`}
              className="flex w-full items-center gap-2.5 rounded-lg p-2 text-left transition-colors hover:bg-sidebar-accent"
              type="button"
            />
          )
        }
      >
        <PersonAvatar
          avatarUrl={me.avatarUrl}
          className={compact ? "size-[24px]" : undefined}
          id={me.id}
          name={me.name}
          size={compact ? "sm" : "md"}
        />
        {compact ? null : (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-sm">
                {me.name}
              </span>
              <span className="block truncate text-muted-foreground text-xs">
                {me.email ?? "Placeholder account"}
              </span>
            </span>
            <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={compact ? "end" : "start"}
        className={compact ? "w-64 min-w-0 max-w-[calc(100vw-24px)]" : "w-64"}
        side={compact ? "bottom" : "top"}
      >
        <DropdownMenuGroup>
          <DropdownMenuItem render={<Link to="/app/settings" />}>
            <Settings />
            Settings
          </DropdownMenuItem>
          <DropdownMenuItem render={<Link to="/app/settings?tab=agents" />}>
            <Bot />
            Agents
          </DropdownMenuItem>
          <DropdownMenuItem render={<Link to="/app/settings?tab=import" />}>
            <ArrowLeftRight />
            Import &amp; export
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {compact ? (
          <DropdownMenuRadioGroup
            onValueChange={setTheme}
            value={theme ?? "system"}
          >
            <DropdownMenuLabel>Theme</DropdownMenuLabel>
            <DropdownMenuRadioItem value="light">
              <Sun />
              Light
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="dark">
              <Moon />
              Dark
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="system">
              <Monitor />
              System
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        ) : (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <SunMoon />
              Theme
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup
                onValueChange={setTheme}
                value={theme ?? "system"}
              >
                <DropdownMenuRadioItem value="light">
                  <Sun />
                  Light
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="dark">
                  <Moon />
                  Dark
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="system">
                  <Monitor />
                  System
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        <DropdownMenuSeparator />
        <Form action="/auth/logout" method="post">
          <DropdownMenuItem
            nativeButton
            render={
              <button
                className="w-full text-left"
                onClick={forgetPersonAnalytics}
                type="submit"
              />
            }
          >
            <LogOut />
            Sign out
          </DropdownMenuItem>
        </Form>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function SidebarPanel({ shell }: { shell: ShellData }) {
  const { openExpenseEditor } = useExpenseEditor()

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-16 shrink-0 items-center px-5">
        <BrandLogo to="/app" />
      </div>

      <div className="px-3">
        <Button
          className="w-full justify-start"
          onClick={() => openExpenseEditor()}
          size="lg"
        >
          <Plus />
          Add expense
          <kbd className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-sm border border-primary-foreground/25 px-1 font-mono text-[10px] text-primary-foreground/80">
            N
          </kbd>
        </Button>
      </div>

      <nav className="mt-5 flex-1 overflow-y-auto px-3 pb-4">
        <div className="space-y-0.5">
          {navigation.map((item) => (
            <NavLink
              className={({ isActive }) => itemClassName(isActive)}
              end={item.end}
              key={item.to}
              to={item.to}
            >
              <item.icon className="size-4" />
              <span>{item.label}</span>
              {item.label === "Activity" && shell.unreadCount > 0 ? (
                <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 font-medium text-[10px] text-primary-foreground">
                  {shell.unreadCount}
                </span>
              ) : null}
            </NavLink>
          ))}
        </div>

        <section className="mt-6">
          <h2 className="px-2.5 pb-1.5 font-medium text-muted-foreground text-xs">
            <Link
              className="rounded-sm transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              to="/app/groups"
            >
              Groups
            </Link>
          </h2>
          <div className="space-y-0.5">
            {shell.groups.map((group) => (
              <SidebarGroupLink group={group} key={group.id} />
            ))}
            <SidebarActionLink
              icon={Plus}
              label="New group"
              to="/app/groups/new"
            />
          </div>
        </section>
      </nav>

      <div className="shrink-0 border-sidebar-border border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <AccountMenu me={shell.me} />
      </div>
    </div>
  )
}

function MobileHeader({ shell }: { shell: ShellData }) {
  return (
    <header
      className="sticky top-0 z-20 flex h-(--app-header-height) shrink-0 items-center border-border border-b bg-background/90 px-[12px] pt-[env(safe-area-inset-top)] backdrop-blur lg:hidden"
      data-app-header
    >
      <BrandLogo
        className="min-h-[44px] gap-[8px] [&>span:first-child]:size-[32px] [&_svg]:h-[20px]"
        to="/app"
      />
      <div className="ml-auto flex shrink-0 items-center gap-[4px]">
        <Link
          aria-label="Search"
          className={buttonVariants({
            className: "size-[44px] min-h-0 min-w-0 text-muted-foreground",
            size: "icon-sm",
            variant: "ghost",
          })}
          to="/app/expenses"
        >
          <Search className="size-4" />
        </Link>
        <AccountMenu compact me={shell.me} />
      </div>
    </header>
  )
}

function MobileTabBar({ onAddExpense }: { onAddExpense?: () => void }) {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 border-border border-t bg-background/95 backdrop-blur lg:hidden"
      data-app-tab-bar
    >
      <div
        className={cn(
          "mx-auto grid max-w-md items-center pb-[env(safe-area-inset-bottom)]",
          onAddExpense
            ? "grid-cols-[repeat(4,minmax(min-content,1fr))_44px] px-[4px]"
            : "grid-cols-4 px-[8px]"
        )}
      >
        {mobileTabs.map((tab) => (
          <NavLink
            className={({ isActive }) =>
              cn(
                "flex min-h-[56px] min-w-0 flex-col items-center justify-center gap-[4px] text-center font-medium text-[0.625rem] leading-tight transition-colors",
                isActive ? "text-primary" : "text-muted-foreground"
              )
            }
            end={tab.end}
            key={tab.to}
            to={tab.to}
          >
            <tab.icon className="size-[20px] shrink-0" />
            {tab.label}
          </NavLink>
        ))}
        {onAddExpense ? (
          <Button
            aria-label="Add expense"
            className="size-[44px] min-h-0 min-w-0 rounded-full"
            onClick={onAddExpense}
            size="icon"
          >
            <Plus className="size-[24px]" />
          </Button>
        ) : null}
      </div>
    </nav>
  )
}

function ShellFrame({
  children,
  shell,
}: {
  children: ReactNode
  shell: ShellData
}) {
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const { openExpenseEditor } = useExpenseEditor()
  const { open: openSettleUp } = useSettleUp()
  const location = useLocation()
  const hideDockedAdd =
    /^\/app\/expenses\/?$/.test(location.pathname) ||
    /^\/app\/settings(?:\/|$)/.test(location.pathname) ||
    /^\/app\/friends\/[^/]+(?:\/|$)/.test(location.pathname) ||
    /^\/app\/groups\/[^/]+(?:\/|$)/.test(location.pathname)
  const { groupId, personId } = useMatches().at(-1)?.params ?? {}
  const pageContext = groupId
    ? { groupId }
    : personId
      ? { personIds: [personId] }
      : {}

  const gotoHotkeysRef = useGotoHotkeys(() =>
    openSettleUp({
      groupId: pageContext.groupId,
      personId: pageContext.personIds?.[0],
    })
  )

  const shellHotkeysRef = useHotkeys({
    "?": () => setShortcutsOpen(true),
    "/": () => {
      const search = document.querySelector<HTMLInputElement>(
        "[data-search-input]"
      )
      search?.focus()
      search?.select()
    },
    n: () => openExpenseEditor(pageContext),
  })

  return (
    <div
      className="min-h-svh bg-background text-foreground"
      data-app-shell
      ref={shellHotkeysRef}
    >
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] border-sidebar-border border-r bg-sidebar lg:block">
        <SidebarPanel shell={shell} />
      </aside>

      <div className="lg:pl-[248px]">
        <div className="mx-auto flex min-h-svh w-full max-w-[880px] flex-col">
          <MobileHeader shell={shell} />
          <main
            className="min-w-0 flex-1 px-[16px] pb-[calc(var(--app-tab-bar-height)+16px)] sm:px-6 lg:px-0 lg:pt-2 lg:pb-12"
            ref={gotoHotkeysRef}
            onFocus={(event) => {
              const target = event.target
              if (
                !event.currentTarget.contains(target) ||
                !target.matches(":focus-visible")
              ) {
                return
              }
              const frame = event.currentTarget.parentElement
              const header = frame?.querySelector("[data-app-header]")
              const tabs = frame
                ?.closest("[data-app-shell]")
                ?.querySelector("[data-app-tab-bar]")
              if (
                !header?.getClientRects().length ||
                !tabs?.getClientRects().length
              )
                return

              const { top, bottom } = target.getBoundingClientRect()
              const clearTop = header.getBoundingClientRect().bottom + 4
              const clearBottom = tabs.getBoundingClientRect().top - 4
              if (top < clearTop) {
                window.scrollBy({ top: top - clearTop, behavior: "instant" })
              } else if (bottom > clearBottom) {
                window.scrollBy({
                  top: Math.min(bottom - clearBottom, top - clearTop),
                  behavior: "instant",
                })
              }
            }}
          >
            {children}
          </main>
        </div>
      </div>

      <MobileTabBar
        onAddExpense={hideDockedAdd ? undefined : () => openExpenseEditor()}
      />

      <ShortcutsDialog onOpenChange={setShortcutsOpen} open={shortcutsOpen} />
    </div>
  )
}

export function AppShell({
  children,
  shell,
}: {
  children: ReactNode
  shell: ShellData
}) {
  return (
    <DraftNavigationProvider>
      <ExpenseEditorProvider>
        <SettleUpProvider>
          <ShellFrame shell={shell}>{children}</ShellFrame>
          <ExpenseDetailSheetHost />
        </SettleUpProvider>
      </ExpenseEditorProvider>
    </DraftNavigationProvider>
  )
}

export type AppShellContext = {
  shell: ShellData
}

export default function AppLayout() {
  const { me, snapshot } = useLoaderData<typeof loader>()
  const shell = useShellData(toShellMe(me), snapshot)

  return (
    <AppShell shell={shell}>
      <AnalyticsIdentify personId={me.id} />
      <Outlet context={{ shell } satisfies AppShellContext} />
    </AppShell>
  )
}
