import {
  FINISH_SETUP_BODY,
  FINISH_SETUP_BUTTON,
  FINISH_SETUP_DISMISS_LABEL,
  FINISH_SETUP_TITLE,
} from "@chipin/core/first-run"
import {
  HOME_CONVERSION_PREFIX,
  HOME_CONVERSION_SUFFIX,
  HOME_SOURCES_SEPARATOR,
  HOME_SUMMARY_LABELS,
  type HomeConversionPart,
  type HomeFigures,
  type HomePerson,
  type HomeStanding,
  homeConversionLine,
  homeConversionPartSeparator,
  homeConversionPartSuffix,
  homeConversionParts,
  homeFigures,
  homePeople,
  homePersonBalanceParts,
  homePersonCanSettle,
  homePersonSourceGroups,
  homePersonSourcesLine,
  homePersonSourcesMixed,
  homeStanding,
  homeSummary,
  homeSummaryGroups,
  SOURCE_DIRECTION_OWE,
  SOURCE_DIRECTION_OWED,
} from "@chipin/core/home"
import { ChevronDown, ChevronUp, Info, Plus, UsersRound, X } from "lucide-react"
import { useEffect, useState } from "react"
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
import { ApproxAmount } from "~/features/conversion/approx-amount"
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
import { useSettleUp } from "~/features/settle-up/settle-up-context"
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

  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
      <span className="text-muted-foreground">
        {part.direction === "owed" ? "Owed to you" : "You owe"}
      </span>
      <span>
        <Money
          amountMinor={part.amountMinor}
          currency={part.currency}
          tone={part.direction === "owed" ? "owed" : "owe"}
        />
        {homeConversionPartSuffix(part, parts)}
        {rate ? (
          <span className="text-muted-foreground">
            {" ≈ "}
            <Money
              amountMinor={rate.convertedMinor}
              currency={rate.targetCurrency}
              tone="muted"
            />
          </span>
        ) : null}
      </span>
    </li>
  )
}

function ConversionLine({ figures }: { figures: HomeFigures }) {
  const parts = homeConversionParts(figures)
  const converted = figures.converted
  const line = homeConversionLine(figures)
  if (parts.length === 0 || converted === null || line === null) {
    return null
  }
  return (
    <Popover>
      <div className="mt-2 rounded-[10px] bg-primary/10">
        <PopoverTrigger
          aria-label={line}
          className="flex min-h-11 w-full items-start gap-1.5 px-3 py-2.5 text-left text-muted-foreground text-sm transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          <Info className="mt-0.5 size-4 shrink-0" />
          <span>
            {HOME_CONVERSION_PREFIX}
            {parts.map((part, index) => (
              <span key={`${part.currency}-${part.direction}`}>
                {homeConversionPartSeparator(index, parts.length)}
                <Money
                  amountMinor={part.amountMinor}
                  currency={part.currency}
                  tone={part.direction === "owed" ? "owed" : "owe"}
                />
                {homeConversionPartSuffix(part, parts)}
              </span>
            ))}
            {HOME_CONVERSION_SUFFIX}
          </span>
        </PopoverTrigger>
      </div>
      <PopoverContent align="start" className="w-72">
        <p className="font-medium">Converted to {converted.currency}</p>
        <p className="text-muted-foreground text-xs">
          At today&apos;s rate · rates dated{" "}
          {ratesDateLabel(converted.ratesDate)}
        </p>
        <p className="mt-2 font-medium text-muted-foreground text-xs">
          In original currencies
        </p>
        <ul className="space-y-1">
          {parts.map((part) => (
            <ConversionPartRow
              key={`${part.currency}-${part.direction}`}
              part={part}
              parts={parts}
              targetCurrency={converted.currency}
            />
          ))}
        </ul>
        <div className="border-border border-t pt-2">
          <p className="font-medium text-muted-foreground text-xs">
            Total in {converted.currency}
          </p>
          <ul className="mt-1 space-y-1">
            {homeSummaryGroups(figures).map((group) => (
              <li
                className="flex items-baseline justify-between gap-2 text-sm"
                key={group.direction}
              >
                <span className="text-muted-foreground">
                  {group.direction === "owe" ? "You owe" : "You are owed"}
                </span>
                <span>
                  {group.amounts.map((amount, index) => (
                    <span className="whitespace-nowrap" key={amount.currency}>
                      {index > 0 ? " and " : ""}
                      <Money
                        amountMinor={amount.amountMinor}
                        currency={amount.currency}
                        tone={group.direction}
                      />
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </div>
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
}: {
  figures: HomeFigures
  standing: HomeStanding
}) {
  if (standing === "settled") {
    return <>You are all settled up</>
  }

  if (standing === "even") {
    return <>Overall, you&apos;re even</>
  }

  const converted = figures.converted

  if (converted) {
    return (
      <>
        Overall, {converted.netMinor > 0 ? "you are owed" : "you owe"}{" "}
        <Money
          amountMinor={Math.abs(converted.netMinor)}
          className="font-heading"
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
  if (entries.length === 0) {
    return null
  }

  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-sm">
      {entries.map((entry, index) => {
        const label = HOME_SUMMARY_LABELS[entry.direction]

        return (
          <span
            className="inline-flex items-center gap-1.5"
            key={`${entry.currency}-${entry.direction}`}
          >
            {index > 0 ? <span aria-hidden>·</span> : null}
            <span>
              {index === 0
                ? `${label.charAt(0).toUpperCase()}${label.slice(1)}`
                : label}
            </span>
            <Money
              amountMinor={entry.amountMinor}
              currency={entry.currency}
              tone={entry.direction}
            />
          </span>
        )
      })}
    </p>
  )
}

function PersonRow({ entry }: { entry: HomePerson }) {
  const { open } = useSettleUp()
  const balanceParts = homePersonBalanceParts(entry)

  return (
    <li className="group flex flex-col gap-2 border-border/70 border-b py-3 sm:flex-row sm:items-center sm:gap-3">
      <Link
        className="flex min-w-0 flex-1 items-center gap-3 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        to={`/app/friends/${entry.person.id}`}
      >
        <PersonAvatar
          id={entry.person.id}
          isPlaceholder={entry.person.is_placeholder}
          name={entry.person.name}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium text-sm">
            <PersonName person={entry.person} />
          </span>
          <span className="mt-0.5 block text-sm">
            {balanceParts.map((part, index) =>
              part.kind === "text" ? (
                // biome-ignore lint/suspicious/noArrayIndexKey: sentence parts are in a fixed order
                <span className="text-muted-foreground" key={index}>
                  {part.text}
                </span>
              ) : (
                <span className="whitespace-nowrap" key={part.currency}>
                  <Money
                    amountMinor={part.amountMinor}
                    currency={part.currency}
                    tone={part.direction}
                  />
                </span>
              )
            )}
          </span>
          <ApproxAmount
            className="mt-0.5 block"
            converted={entry.converted}
            direction={
              entry.converted && entry.converted.amountMinor !== 0
                ? entry.converted.amountMinor > 0
                  ? "owed"
                  : "owe"
                : null
            }
          />
          {entry.sources.length > 0 ? (
            <span className="mt-0.5 block text-muted-foreground text-xs">
              <span className="sr-only">{homePersonSourcesLine(entry)}</span>
              {homePersonSourceGroups(entry).map((group, index) => (
                <span aria-hidden="true" key={group.key}>
                  {index > 0 ? HOME_SOURCES_SEPARATOR : ""}
                  {group.label}
                  {homePersonSourcesMixed(entry) ? ", " : " "}
                  {group.amounts.map((amount, amountIndex) => (
                    <span key={amount.currency}>
                      {amountIndex > 0 ? " and " : ""}
                      {homePersonSourcesMixed(entry)
                        ? `${amount.direction === "owed" ? SOURCE_DIRECTION_OWED : SOURCE_DIRECTION_OWE} `
                        : null}
                      <Money
                        amountMinor={amount.amountMinor}
                        currency={amount.currency}
                        tone={amount.direction}
                      />
                    </span>
                  ))}
                </span>
              ))}
            </span>
          ) : null}
        </span>
      </Link>
      {homePersonCanSettle(entry) ? (
        <Button
          className="ml-11 min-h-11 shrink-0 self-start sm:ml-0 sm:min-h-8 sm:self-center"
          onClick={() => open({ personId: entry.person.id })}
          size="sm"
          variant="outline"
        >
          Settle up
        </Button>
      ) : null}
    </li>
  )
}

function PeopleList({ people }: { people: HomePerson[] }) {
  return (
    <ul className="mt-6 border-border border-t">
      {people.map((entry) => (
        <PersonRow entry={entry} key={entry.person.id} />
      ))}
    </ul>
  )
}

function SettledPeople({ people }: { people: HomePerson["person"][] }) {
  const [open, setOpen] = useState(false)

  return (
    <div className="mt-3">
      <button
        aria-label={
          open
            ? "Hide settled friends"
            : `Show ${pluralize(people.length, "settled friend")}`
        }
        className="min-h-11 text-primary text-sm underline-offset-4 transition-colors hover:underline"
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
                className="flex items-center gap-2.5 rounded-md py-1 text-muted-foreground text-sm transition-colors hover:text-foreground"
                to={`/app/friends/${person.id}`}
              >
                <PersonAvatar
                  id={person.id}
                  isPlaceholder={person.is_placeholder}
                  name={person.name}
                  size="sm"
                />
                {person.name}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function HomeSkeleton() {
  return (
    <div className="py-5 lg:py-8">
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
  const [showFinishSetup, setShowFinishSetup] = useState(false)
  const skippedKey = setupSkippedStorageKey(shell.me.id)
  const savedKey = aboutSavedStorageKey(shell.me.id)

  useEffect(() => {
    if (searchParams.get(SETUP_FINISHED_PARAM) === "1") {
      try {
        window.localStorage.setItem(savedKey, "1")
        window.localStorage.removeItem(skippedKey)
      } catch {
        // The card stays hidden below either way.
      }
      setShowFinishSetup(false)
      const next = new URLSearchParams(searchParams)
      next.delete(SETUP_FINISHED_PARAM)
      if (next.get(MASKED_NAME_PARAM) === "1") {
        toast.info(MASKED_NAME_NOTICE, { id: MASKED_NAME_PARAM })
        next.delete(MASKED_NAME_PARAM)
      }
      setSearchParams(next, { preventScrollReset: true, replace: true })
      return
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
    setShowFinishSetup(
      shouldShowFinishSetupCard({ aboutSaved, stored, userId: shell.me.id })
    )
  }, [savedKey, searchParams, setSearchParams, shell.me.id, skippedKey])

  const dismissFinishSetup = () => {
    try {
      window.localStorage.removeItem(skippedKey)
    } catch {
      return
    }
    setShowFinishSetup(false)
  }

  const finishSetupCard = showFinishSetup ? (
    <FinishSetupCard onDismiss={dismissFinishSetup} />
  ) : null

  if (balancesQuery.isPending) {
    return <HomeSkeleton />
  }

  if (balancesQuery.isError) {
    return (
      <p className="py-10 text-muted-foreground text-sm">
        Couldn&apos;t load your balances. Try again in a moment.
      </p>
    )
  }

  const friends = balances?.friends ?? []
  if (shell.groups.length === 0 && friends.length === 0) {
    return (
      <div className="py-5 lg:py-8">
        {finishSetupCard}
        <FirstRun defaultCurrency={shell.me.defaultCurrency} />
      </div>
    )
  }

  const figures = homeFigures(balances)
  const people = homePeople(balances?.friends)
  const standing = homeStanding(figures, people)

  return (
    <div className="py-5 lg:py-8">
      {finishSetupCard}
      <header>
        <h1 className="font-heading font-semibold text-2xl tracking-tight sm:text-3xl">
          <Headline figures={figures} standing={standing} />
        </h1>
        <Summary figures={figures} />
        <ConversionLine figures={figures} />
      </header>

      {people.active.length > 0 ? <PeopleList people={people.active} /> : null}

      {people.settled.length > 0 ? (
        <SettledPeople people={people.settled} />
      ) : null}
    </div>
  )
}
