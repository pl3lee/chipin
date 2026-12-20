import {
  canCollectItemClaims,
  type ExpenseEditorAction,
  type ExpenseEditorState,
  editorTotalMinor,
  hasUnclaimedLines,
  itemTotalMinor,
  remainingToAssign,
  SPLIT_METHOD_CONTROL_LABELS,
  SPLIT_METHODS,
  type SplitMethod,
} from "@chipin/core/expense-editor"
import type { EditorPerson } from "@chipin/core/person"
import { displayName } from "@chipin/core/person"
import { CircleAlert, Plus, X } from "lucide-react"
import type { Dispatch } from "react"
import { Link } from "react-router"
import { Money } from "~/components/money"
import { PersonAvatar } from "~/components/person-avatar"
import { Button } from "~/components/ui/button"
import { Checkbox } from "~/components/ui/checkbox"
import { Input } from "~/components/ui/input"
import { pluralize } from "~/lib/plural"
import { cn } from "~/lib/utils"

export type SplitPanelProps = {
  currency: string
  defaultSplitGroup?: { id: string; name: string } | null
  directory: Record<string, EditorPerson>
  dispatch: Dispatch<ExpenseEditorAction<File>>
  error?: string | null
  meId: string
  pending: boolean
  preview: Record<string, number> | null
  previewError?: string | null
  state: ExpenseEditorState<File>
}

const remainingLabel = (state: ExpenseEditorState<File>) => {
  const remaining = remainingToAssign(state)

  switch (remaining.kind) {
    case "settled": {
      if (state.splitMethod === "itemized") {
        return itemTotalMinor(state) > 0 ? (
          <span className="text-muted-foreground">
            Extras spread over the items
          </span>
        ) : (
          <span className="text-muted-foreground">
            Add items to set the total
          </span>
        )
      }

      const included = state.participants.filter(
        (participant) => participant.included
      ).length
      return (
        <span className="text-muted-foreground">
          Split equally between {pluralize(included, "person", "people")}
        </span>
      )
    }
    case "minor": {
      if (remaining.remainingMinor === 0) {
        return <span className="text-owed">All assigned</span>
      }
      if (remaining.remainingMinor < 0) {
        return (
          <span className="text-muted-foreground">
            <Money
              amountMinor={-remaining.remainingMinor}
              currency={state.currency}
              tone="owe"
            />{" "}
            over
          </span>
        )
      }
      if (state.splitMethod === "adjustment") {
        return (
          <span className="text-muted-foreground">
            Base{" "}
            <Money
              amountMinor={remaining.remainingMinor}
              className="text-foreground"
              currency={state.currency}
            />{" "}
            split equally, adjustments on top
          </span>
        )
      }

      return (
        <span className="text-muted-foreground">
          <Money
            amountMinor={remaining.remainingMinor}
            currency={state.currency}
            tone="owe"
          />{" "}
          left to assign
        </span>
      )
    }
    case "percent": {
      if (Math.abs(remaining.remainingPercent) < 0.00005) {
        return <span className="text-owed">All assigned</span>
      }
      return (
        <span className="text-muted-foreground">
          {Math.abs(remaining.remainingPercent).toLocaleString("en-US", {
            maximumFractionDigits: 4,
          })}
          % {remaining.remainingPercent > 0 ? "left to assign" : "over"}
        </span>
      )
    }
    case "shares":
      return (
        <span className="text-muted-foreground">
          Total weight{" "}
          {remaining.totalShares.toLocaleString("en-US", {
            maximumFractionDigits: 4,
          })}
        </span>
      )
  }
}

const methodValue = (state: ExpenseEditorState<File>, personId: string) =>
  state.participants.find((participant) => participant.personId === personId)

export function SplitPanel({
  currency,
  defaultSplitGroup,
  directory,
  dispatch,
  error,
  meId,
  pending,
  preview,
  previewError,
  state,
}: SplitPanelProps) {
  const total = editorTotalMinor(state)
  const claimsAfterSave = canCollectItemClaims(state)
  const included = state.participants.filter(
    (participant) => participant.included
  )
  const settingsGroup =
    state.splitMethod === "shares" && defaultSplitGroup
      ? defaultSplitGroup
      : null

  return (
    <div
      className="space-y-3 rounded-[10px] bg-muted/40 p-3"
      id="expense-split-panel"
    >
      <div className="grid grid-cols-3 gap-1 rounded-md bg-muted p-0.5 sm:grid-cols-6">
        {SPLIT_METHODS.map((method) => (
          <button
            aria-pressed={state.splitMethod === method}
            className={cn(
              "min-h-11 rounded-sm px-1.5 py-1.5 font-medium text-sm transition-colors sm:min-h-8",
              state.splitMethod === method
                ? "bg-card text-foreground shadow-[0_1px_2px_oklch(0.22_0.01_75/0.08)]"
                : "text-muted-foreground hover:text-foreground"
            )}
            key={method}
            onClick={() =>
              dispatch({
                type: "setSplitMethod",
                method: method as SplitMethod,
              })
            }
            type="button"
          >
            {SPLIT_METHOD_CONTROL_LABELS[method]}
          </button>
        ))}
      </div>

      {settingsGroup ? (
        <p className="text-muted-foreground text-xs">
          Default split from group settings ·{" "}
          <Link
            className="underline underline-offset-2 hover:text-foreground"
            to={`/app/groups/${settingsGroup.id}?tab=settings`}
          >
            {settingsGroup.name} settings
          </Link>
        </p>
      ) : null}

      {claimsAfterSave ? null : (
        <div className="space-y-1">
          <p className="sr-only" role="status">
            {pending ? "Updating split…" : ""}
          </p>
          {state.splitMethod === "adjustment" ? (
            <p
              className="text-muted-foreground text-xs"
              id="expense-adjustment-help"
            >
              Enter an adjustment for each person. The computed share includes
              their part of the base amount.
            </p>
          ) : null}
          {state.peopleIds.map((personId) => {
            const person = directory[personId]
            const participant = methodValue(state, personId)
            const isIncluded = participant?.included ?? false
            const share = preview?.[personId]

            return (
              <div
                className={cn(
                  "flex items-center gap-2 rounded-md px-1.5 py-1",
                  !isIncluded && "opacity-60"
                )}
                key={personId}
              >
                <Checkbox
                  aria-label={`Split with ${displayName(person, meId, "person")}`}
                  checked={isIncluded}
                  onCheckedChange={() =>
                    dispatch({ type: "toggleParticipant", personId })
                  }
                />
                <PersonAvatar
                  id={personId}
                  isPlaceholder={person?.isPlaceholder}
                  name={person?.name ?? "?"}
                  size="sm"
                />
                <span className="min-w-0 flex-1 truncate text-sm">
                  {displayName(person, meId, "Unknown")}
                </span>
                {isIncluded &&
                state.splitMethod !== "equal" &&
                state.splitMethod !== "itemized" ? (
                  <span className="flex flex-col gap-1">
                    {state.splitMethod === "adjustment" ? (
                      <span
                        aria-hidden
                        className="text-[11px] text-muted-foreground"
                      >
                        Adjustment
                      </span>
                    ) : null}
                    <span className="flex items-center gap-1">
                      <Input
                        aria-describedby={
                          [
                            state.splitMethod === "adjustment"
                              ? "expense-adjustment-help"
                              : null,
                            error ? "expense-split-error" : null,
                          ]
                            .filter(Boolean)
                            .join(" ") || undefined
                        }
                        aria-invalid={error ? true : undefined}
                        aria-label={`${displayName(person, meId, "Person")} split value`}
                        className={cn(
                          "h-8 w-16 text-right font-mono text-sm sm:w-24",
                          error && "border-destructive"
                        )}
                        inputMode="decimal"
                        onChange={(event) =>
                          dispatch({
                            type: "setParticipantValue",
                            personId,
                            value: event.target.value,
                          })
                        }
                        placeholder={
                          state.splitMethod === "percent" ? "0" : "0.00"
                        }
                        value={participant?.value ?? ""}
                      />
                      {state.splitMethod === "percent" ? (
                        <span className="text-muted-foreground text-xs">%</span>
                      ) : null}
                    </span>
                  </span>
                ) : null}
                <span
                  className={cn(
                    "flex min-h-5 w-20 shrink-0 flex-col items-end justify-center text-right",
                    !isIncluded && "text-muted-foreground"
                  )}
                >
                  {isIncluded && state.splitMethod === "adjustment" ? (
                    <span className="text-[11px] text-muted-foreground">
                      Share
                    </span>
                  ) : null}
                  {!isIncluded ? (
                    <span className="text-[11px]">excluded</span>
                  ) : pending ? (
                    <span aria-hidden className="text-muted-foreground text-xs">
                      Updating…
                    </span>
                  ) : share === undefined ? (
                    <span className="font-mono text-muted-foreground text-xs">
                      —
                    </span>
                  ) : (
                    <Money
                      amountMinor={share}
                      className="font-medium text-sm"
                      currency={currency}
                    />
                  )}
                </span>
              </div>
            )
          })}
        </div>
      )}

      {state.splitMethod === "itemized" ? (
        <div className="space-y-2 border-border border-t pt-3">
          {state.items.map((item) => (
            <div className="space-y-2 rounded-md bg-card p-2" key={item.key}>
              <div className="flex items-center gap-2">
                <Input
                  aria-describedby={error ? "expense-split-error" : undefined}
                  aria-invalid={error ? true : undefined}
                  aria-label="Item name"
                  className={cn("h-8 flex-1", error && "border-destructive")}
                  onChange={(event) =>
                    dispatch({
                      type: "setItem",
                      key: item.key,
                      patch: { name: event.target.value },
                    })
                  }
                  placeholder="Item"
                  value={item.name}
                />
                <Input
                  aria-describedby={error ? "expense-split-error" : undefined}
                  aria-invalid={error ? true : undefined}
                  aria-label={`${item.name || "Item"} amount`}
                  className={cn(
                    "h-8 w-24 text-right font-mono text-sm",
                    error && "border-destructive"
                  )}
                  inputMode="decimal"
                  onChange={(event) =>
                    dispatch({
                      type: "setItem",
                      key: item.key,
                      patch: { amount: event.target.value },
                    })
                  }
                  placeholder="0.00"
                  value={item.amount}
                />
                <Button
                  aria-label={`Remove ${item.name || "item"}`}
                  onClick={() =>
                    dispatch({ type: "removeItem", key: item.key })
                  }
                  size="icon-xs"
                  type="button"
                  variant="ghost"
                >
                  <X />
                </Button>
              </div>
              {claimsAfterSave ? null : (
                <div className="flex flex-wrap items-center gap-1">
                  {state.participants.map((participant) => {
                    const person = directory[participant.personId]
                    const assigned = item.personIds.includes(
                      participant.personId
                    )
                    return (
                      <button
                        aria-pressed={assigned}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full border py-0 pr-2 pl-0.5 text-xs transition-colors",
                          assigned
                            ? "border-primary/40 bg-accent text-accent-foreground"
                            : "border-border text-muted-foreground hover:bg-muted"
                        )}
                        key={participant.personId}
                        onClick={() =>
                          dispatch({
                            type: "toggleItemPerson",
                            key: item.key,
                            personId: participant.personId,
                          })
                        }
                        type="button"
                      >
                        <PersonAvatar
                          id={participant.personId}
                          isPlaceholder={person?.isPlaceholder}
                          name={person?.name ?? "?"}
                          size="sm"
                        />
                        {displayName(person, meId, "Unknown")}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          ))}
          <div className="flex items-center justify-between gap-2">
            <Button
              onClick={() => dispatch({ type: "addItem" })}
              size="sm"
              type="button"
              variant="outline"
            >
              <Plus />
              Add item
            </Button>
            <div className="flex items-center gap-2">
              <label
                className="text-muted-foreground text-xs"
                htmlFor="expense-extras"
              >
                Tax, tip &amp; fees
              </label>
              <Input
                aria-describedby={error ? "expense-split-error" : undefined}
                aria-invalid={error ? true : undefined}
                className={cn(
                  "h-8 w-24 text-right font-mono text-sm",
                  error && "border-destructive"
                )}
                id="expense-extras"
                inputMode="decimal"
                onChange={(event) =>
                  dispatch({ type: "setExtras", value: event.target.value })
                }
                placeholder="0.00"
                value={state.extras}
              />
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Extras spread proportionally over the items.
          </p>
          {state.groupId !== null && hasUnclaimedLines(state) ? (
            <p className="text-[11px] text-muted-foreground">
              Unclaimed lines count toward the payer until someone claims them.
            </p>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p
          className="flex items-center gap-1.5 text-destructive text-xs"
          id="expense-split-error"
          tabIndex={-1}
        >
          <CircleAlert className="size-3.5 shrink-0" />
          {error}
        </p>
      ) : null}

      <div className="flex items-center justify-between gap-2 border-border border-t pt-2 text-xs">
        <span>
          {error ? null : previewError ? (
            <span className="text-muted-foreground">{previewError}</span>
          ) : (
            remainingLabel(state)
          )}
        </span>
        {total !== null ? (
          <span className="text-muted-foreground">
            Total{" "}
            <Money
              amountMinor={total}
              className="text-foreground"
              currency={currency}
            />
          </span>
        ) : null}
      </div>
      {included.length === 0 ? (
        <p className="text-destructive text-xs">
          Pick at least one person to split with.
        </p>
      ) : null}
    </div>
  )
}
