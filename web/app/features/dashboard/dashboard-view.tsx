import {
  compactBalance,
  compactSectionTitle,
  homeBalanceSections,
} from "@chipin/core/compact-balance"
import {
  FINISH_SETUP_BODY,
  FINISH_SETUP_BUTTON,
  FINISH_SETUP_DISMISS_LABEL,
  FINISH_SETUP_TITLE,
} from "@chipin/core/first-run"
import {
  HOME_SUMMARY_LABELS,
  type HomeConversionPart,
  type HomeFigures,
  type HomePerson,
  type HomeStanding,
  homeConversionPartSuffix,
  homeConversionParts,
  homeFigures,
  homeNetEstimateSentence,
  homePeople,
  homeStanding,
  homeSummary,
} from "@chipin/core/home"
import { ChevronDown, ChevronUp, Info, Plus, UsersRound, X } from "lucide-react"
import { useCallback, useRef, useState, useSyncExternalStore } from "react"
import { Link, useSearchParams } from "react-router"
import { toast } from "sonner"
import { EmptyState } from "~/components/empty-state"
import { Money } from "~/components/money"
import { PersonAvatar } from "~/components/person-avatar"
import { PersonName } from "~/components/person-name"
import { Button, buttonVariants } from "~/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover"
import { Skeleton } from "~/components/ui/skeleton"
import { ratesDateLabel } from "~/features/conversion/conversion"
import { useExpenseEditor } from "~/features/expense-editor/editor-context"
import { useRateHint } from "~/features/expense-editor/use-rate-hint"
import { CreateGroupDialog } from "~/features/groups/create-group-dialog"
import {
  aboutSavedStorageKey,
  MASKED_NAME_NOTICE,
  MASKED_NAME_PARAM,
  SETUP_FINISHED_PARAM,
  setupSkippedStorageKey,
  shouldShowFinishSetupCard,
} from "~/features/onboarding/welcome"
import {
  CompactBalance,
  CompactRatesNote,
  type CompactRatesSummary,
  compactRatesSummary,
} from "~/features/people/compact-balance"
import type { ShellData } from "~/features/shell/shell-data"
import { useGetV1Balances } from "~/generated/api/client"
import { successData } from "~/lib/api-response"
import { pluralize } from "~/lib/plural"

function ConversionPartRow({
  part,
  parts,
  targetCurrency,
}: {
  part: HomeConversionPart
  parts: readonly HomeConversionPart[]
  targetCurrency: string
}) {
  const rate = useRateHint({
    amountMinor: part.amountMinor,
    currency: part.currency,
    targetCurrency,
  })

  const suffix = homeConversionPartSuffix(part, parts)

  return (
    <li className="flex min-w-0 max-w-full flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-sm">
      <span className="min-w-0 text-muted-foreground [overflow-wrap:anywhere]">
        {part.direction === "owed" ? "Owed to you" : "You owe"}
      </span>
      <span className="flex min-w-0 max-w-full flex-wrap items-baseline justify-end gap-x-1 gap-y-0.5 text-right">
        <Money
          amountMinor={part.amountMinor}
          className="min-w-0 [overflow-wrap:anywhere]"
          currency={part.currency}
          tone={part.direction === "owed" ? "owed" : "owe"}
        />
        {suffix ? (
          <span className="min-w-0 [overflow-wrap:anywhere]">{suffix}</span>
        ) : null}
        {rate ? (
          <span className="inline-flex min-w-0 max-w-full flex-wrap items-baseline justify-end gap-x-1 text-muted-foreground">
            <span aria-hidden="true">≈</span>
            <span className="sr-only">approximately </span>
            <Money
              amountMinor={rate.convertedMinor}
              className="min-w-0 [overflow-wrap:anywhere]"
              currency={rate.targetCurrency}
              tone="muted"
            />
          </span>
        ) : null}
      </span>
    </li>
  )
}

function ConversionLine({
  figures,
  rates,
}: {
  figures: HomeFigures
  rates: CompactRatesSummary | null
}) {
  const parts = homeConversionParts(figures)
  const converted = figures.converted
  if (parts.length === 0 || converted === null) {
    return null
  }
  return (
    <Popover>
      <div className="mt-2 rounded-[10px] bg-primary/10">
        <PopoverTrigger
          aria-label={
            rates
              ? `${rates.label}. Show rate details`
              : `Rate details for ${converted.currency}`
          }
          className="flex min-h-11 w-full items-start gap-1.5 px-3 py-2.5 text-left text-muted-foreground text-sm transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          <Info className="mt-0.5 size-4 shrink-0" />
          <span>{rates ? rates.label : "Rate details"}</span>
        </PopoverTrigger>
      </div>
      <PopoverContent
        align="start"
        className="max-h-(--available-height) max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain"
      >
        <p className="min-w-0 font-medium [overflow-wrap:anywhere]">
          Converted to {converted.currency}
        </p>
        <p className="min-w-0 text-muted-foreground text-xs [overflow-wrap:anywhere]">
          Rates dated {ratesDateLabel(converted.ratesDate)}
        </p>
        <p className="mt-2 min-w-0 font-medium text-muted-foreground text-xs [overflow-wrap:anywhere]">
          In original currencies
        </p>
        <ul className="min-w-0 space-y-1">
          {parts.map((part) => (
            <ConversionPartRow
              key={`${part.currency}-${part.direction}`}
              part={part}
              parts={parts}
              targetCurrency={converted.currency}
            />
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  )
}

function FinishSetupCard({ onDismiss }: { onDismiss: () => void }) {
  return (
    <section className="mb-6 rounded-[10px] border border-border bg-card p-5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="font-heading font-semibold text-base">
            {FINISH_SETUP_TITLE}
          </h2>
          <p className="mt-1 text-muted-foreground text-sm">
            {FINISH_SETUP_BODY}
          </p>
        </div>
        <button
          aria-label={FINISH_SETUP_DISMISS_LABEL}
          className="flex min-h-11 min-w-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          onClick={onDismiss}
          type="button"
        >
          <X className="size-5" />
        </button>
      </div>
      <Link
        className={buttonVariants({ className: "mt-4" })}
        to="/welcome?step=about&standalone=1"
      >
        {FINISH_SETUP_BUTTON}
      </Link>
    </section>
  )
}

function Headline({
  figures,
  standing,
  estimated,
}: {
  figures: HomeFigures
  standing: HomeStanding
  estimated: boolean
}) {
  if (standing === "settled") {
    return <>You are all settled up</>
  }

  if (standing === "even") {
    return <>Overall, you&apos;re even</>
  }

  const converted = estimated ? figures.converted : null

  if (converted) {
    return (
      <>
        Overall, {converted.netMinor > 0 ? "you are owed" : "you owe"}{" "}
        <span aria-hidden="true">≈ </span>
        <Money
          amountMinor={Math.abs(converted.netMinor)}
          className="font-heading [overflow-wrap:anywhere]"
          currency={converted.currency}
          tone={converted.netMinor > 0 ? "owed" : "owe"}
        />
      </>
    )
  }

  const nets = figures.rows.filter((row) => row.netMinor !== 0)

  return (
    <>
      Overall,{" "}
      {nets.map((row, index) => (
        <span key={row.currency}>
          {index > 0 ? " and " : ""}
          {row.netMinor > 0 ? "you are owed" : "you owe"}{" "}
          <Money
            amountMinor={Math.abs(row.netMinor)}
            className="font-heading"
            currency={row.currency}
            tone={row.netMinor > 0 ? "owed" : "owe"}
          />
        </span>
      ))}
    </>
  )
}

function Summary({ figures }: { figures: HomeFigures }) {
  const entries = homeSummary(figures)
  const hasOwe = entries.some((entry) => entry.direction === "owe")
  const hasOwed = entries.some((entry) => entry.direction === "owed")
  if (!hasOwe || !hasOwed) {
    return null
  }

  return (
    <p className="mt-2 flex min-w-0 max-w-full flex-wrap items-start gap-x-2 gap-y-1 text-muted-foreground text-sm">
      {entries.map((entry, index) => {
        const label = HOME_SUMMARY_LABELS[entry.direction]

        return (
          <span
            className="inline-flex min-w-0 max-w-full flex-wrap items-baseline gap-x-1.5 gap-y-0.5"
            key={`${entry.currency}-${entry.direction}`}
          >
            {index > 0 ? <span aria-hidden>·</span> : null}
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {index === 0
                ? `${label.charAt(0).toUpperCase()}${label.slice(1)}`
                : label}
            </span>
            <Money
              amountMinor={entry.amountMinor}
              className="min-w-0 [overflow-wrap:anywhere]"
              currency={entry.currency}
              tone={entry.direction}
            />
          </span>
        )
      })}
    </p>
  )
}

function PersonRow({
  entry,
  sharedRatesDate,
}: {
  entry: HomePerson
  sharedRatesDate: string | null
}) {
  return (
    <li className="border-border/70 border-b py-3">
      <Link
        className="flex min-w-0 items-start gap-3 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        to={`/app/friends/${entry.person.id}`}
      >
        <PersonAvatar
          id={entry.person.id}
          isPlaceholder={entry.person.is_placeholder}
          name={entry.person.name}
        />
        <CompactBalance
          balances={entry.balances}
          className="min-w-0 flex-1"
          converted={entry.converted}
          sharedRatesDate={sharedRatesDate}
          showSingleLabel={false}
          title={
            <span className="block font-medium text-sm [overflow-wrap:anywhere]">
              <PersonName person={entry.person} />
            </span>
          }
        />
      </Link>
    </li>
  )
}

function PeopleList({
  people,
  sharedRatesDate,
}: {
  people: HomePerson[]
  sharedRatesDate: string | null
}) {
  const sections = homeBalanceSections(people)

  return (
    <>
      {sections.map((section) => (
        <section className="mt-6" key={section.direction}>
          <h2 className="mb-2 font-medium text-muted-foreground text-sm">
            {compactSectionTitle(section.direction)}
          </h2>
          <ul className="border-border border-t">
            {section.people.map((entry) => (
              <PersonRow
                entry={entry}
                key={entry.person.id}
                sharedRatesDate={sharedRatesDate}
              />
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}

function SettledPeople({ people }: { people: HomePerson["person"][] }) {
  const [open, setOpen] = useState(false)

  return (
    <div className="mt-3">
      <button
        aria-expanded={open}
        className="min-h-11 text-primary text-sm underline-offset-4 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        onClick={() => setOpen((value) => !value)}
        type="button"
      >
        {open
          ? "Hide settled friends"
          : `Show ${pluralize(people.length, "settled friend")}`}
        {open ? (
          <ChevronUp aria-hidden="true" className="ml-1 inline size-4" />
        ) : (
          <ChevronDown aria-hidden="true" className="ml-1 inline size-4" />
        )}
      </button>
      {open ? (
        <ul className="mt-2 space-y-1">
          {people.map((person) => (
            <li key={person.id}>
              <Link
                className="flex min-h-11 items-center gap-2.5 rounded-md py-1 text-muted-foreground text-sm transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                to={`/app/friends/${person.id}`}
              >
                <PersonAvatar
                  id={person.id}
                  isPlaceholder={person.is_placeholder}
                  name={person.name}
                  size="sm"
                />
                <PersonName person={person} />
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

const subscribeStorage = (onChange: () => void) => {
  window.addEventListener("storage", onChange)
  return () => window.removeEventListener("storage", onChange)
}

const getServerFinishSetup = () => "0"

function HomeSkeleton({ nodeRef }: { nodeRef?: React.Ref<HTMLDivElement> }) {
  return (
    <div className="py-5 lg:py-8" ref={nodeRef}>
      <Skeleton className="h-8 w-72" />
      <Skeleton className="mt-3 h-4 w-56" />
      <div className="mt-8 space-y-1">
        {[0, 1, 2].map((row) => (
          <div className="flex items-center gap-3 py-3" key={row}>
            <Skeleton className="size-8 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-32" />
              <Skeleton className="h-3 w-24" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function FirstRun({ defaultCurrency }: { defaultCurrency: string }) {
  const { open } = useExpenseEditor()
  const [createGroupOpen, setCreateGroupOpen] = useState(false)

  return (
    <div className="py-6">
      <EmptyState
        action={
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button onClick={() => open()}>
              <Plus />
              Add expense
            </Button>
            <Button onClick={() => setCreateGroupOpen(true)} variant="outline">
              <UsersRound />
              New group
            </Button>
          </div>
        }
        description="Add a group or an expense and ChipIn keeps track of who owes whom."
        icon={UsersRound}
        title="No balances yet."
      />
      <p className="mt-4 text-center">
        <Link
          className="text-muted-foreground text-sm underline underline-offset-4 hover:text-foreground"
          to="/app/settings?tab=import"
        >
          Import a Splitwise CSV
        </Link>
      </p>
      <CreateGroupDialog
        defaultCurrency={defaultCurrency}
        onOpenChange={setCreateGroupOpen}
        open={createGroupOpen}
      />
    </div>
  )
}

export function Home({ shell }: { shell: ShellData }) {
  const balancesQuery = useGetV1Balances()
  const balances = successData(balancesQuery.data?.data)
  const [searchParams, setSearchParams] = useSearchParams()
  const skippedKey = setupSkippedStorageKey(shell.me.id)
  const savedKey = aboutSavedStorageKey(shell.me.id)
  const [dismissedFor, setDismissedFor] = useState<string | null>(null)
  const handledFinishSetup = useRef<string | null>(null)
  const finishSetupPending = searchParams.get(SETUP_FINISHED_PARAM) === "1"
  const storedFinishSetup = useSyncExternalStore(
    subscribeStorage,
    () => {
      if (finishSetupPending) {
        return "0"
      }
      let stored: string | null = null
      let aboutSaved: string | null = null
      try {
        stored = window.localStorage.getItem(skippedKey)
        aboutSaved = window.localStorage.getItem(savedKey)
      } catch {
        stored = null
        aboutSaved = null
      }
      return shouldShowFinishSetupCard({
        aboutSaved,
        stored,
        userId: shell.me.id,
      })
        ? "1"
        : "0"
    },
    getServerFinishSetup
  )
  const showFinishSetup =
    storedFinishSetup === "1" && dismissedFor !== shell.me.id
  const finishSetupRef = useCallback(
    (node: HTMLElement | null) => {
      if (node === null) {
        return
      }
      if (searchParams.get(SETUP_FINISHED_PARAM) !== "1") {
        handledFinishSetup.current = null
        return
      }
      const signature = searchParams.toString()
      if (handledFinishSetup.current === signature) {
        return
      }
      handledFinishSetup.current = signature
      try {
        window.localStorage.setItem(savedKey, "1")
        window.localStorage.removeItem(skippedKey)
      } catch {
        // The card stays hidden below either way.
      }
      const next = new URLSearchParams(searchParams)
      next.delete(SETUP_FINISHED_PARAM)
      if (next.get(MASKED_NAME_PARAM) === "1") {
        toast.info(MASKED_NAME_NOTICE, { id: MASKED_NAME_PARAM })
        next.delete(MASKED_NAME_PARAM)
      }
      setSearchParams(next, { preventScrollReset: true, replace: true })
    },
    [savedKey, searchParams, setSearchParams, skippedKey]
  )

  const dismissFinishSetup = () => {
    try {
      window.localStorage.removeItem(skippedKey)
    } catch {
      return
    }
    setDismissedFor(shell.me.id)
  }

  const finishSetupCard = showFinishSetup ? (
    <FinishSetupCard onDismiss={dismissFinishSetup} />
  ) : null

  if (balancesQuery.isPending) {
    return <HomeSkeleton nodeRef={finishSetupRef} />
  }

  if (balancesQuery.isError) {
    return (
      <p className="py-10 text-muted-foreground text-sm" ref={finishSetupRef}>
        Couldn&apos;t load your balances. Try again in a moment.
      </p>
    )
  }

  const friends = balances?.friends ?? []
  if (shell.groups.length === 0 && friends.length === 0) {
    return (
      <div className="py-5 lg:py-8" ref={finishSetupRef}>
        {finishSetupCard}
        <FirstRun defaultCurrency={shell.me.defaultCurrency} />
      </div>
    )
  }

  const figures = homeFigures(balances)
  const estimate = homeNetEstimateSentence(figures)
  const people = homePeople(balances?.friends)
  const standing = homeStanding(figures, people)
  const headlineEstimate =
    estimate && figures.converted
      ? {
          amountMinor: figures.converted.netMinor,
          currency: figures.converted.currency,
          ratesDate: figures.converted.ratesDate,
        }
      : null
  const activeEstimates = people.active.map(
    (entry) => compactBalance(entry.balances, entry.converted).estimate
  )
  const headlineRates = compactRatesSummary(
    headlineEstimate ? [headlineEstimate] : []
  )
  const rowRates = compactRatesSummary(activeEstimates)
  const distinctRowRates =
    rowRates !== null &&
    (estimate === null || rowRates.date !== headlineRates?.date)
      ? rowRates
      : null
  const sharedRatesDate = rowRates?.date ?? null

  return (
    <div className="py-5 lg:py-8" ref={finishSetupRef}>
      {finishSetupCard}
      <header>
        <h1
          aria-label={estimate ?? undefined}
          className="font-heading font-semibold text-2xl tracking-tight sm:text-3xl"
        >
          {estimate &&
          figures.converted &&
          (headlineRates === null || standing === "even") ? (
            <span className="mb-1 block font-medium font-sans text-muted-foreground text-sm">
              Estimated total in {figures.converted.currency}
              {headlineRates === null
                ? ` · rates dated ${ratesDateLabel(figures.converted.ratesDate)}`
                : null}
            </span>
          ) : null}
          <Headline
            estimated={estimate !== null}
            figures={figures}
            standing={standing}
          />
        </h1>
        <Summary figures={figures} />
        <ConversionLine figures={figures} rates={headlineRates} />
        {distinctRowRates ? (
          <CompactRatesNote className="mt-2" summary={distinctRowRates} />
        ) : null}
      </header>

      {people.active.length > 0 ? (
        <PeopleList people={people.active} sharedRatesDate={sharedRatesDate} />
      ) : null}

      {people.settled.length > 0 ? (
        <SettledPeople people={people.settled} />
      ) : null}
    </div>
  )
}
