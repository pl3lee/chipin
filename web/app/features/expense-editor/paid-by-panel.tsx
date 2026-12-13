import {
  type ExpenseEditorAction,
  type ExpenseEditorState,
  editorTotalMinor,
  payerRemainingMinor,
} from "@chipin/core/expense-editor"
import type { EditorPerson } from "@chipin/core/person"
import { Check, CircleAlert } from "lucide-react"
import type { Dispatch } from "react"
import { Money } from "~/components/money"
import { PersonAvatar } from "~/components/person-avatar"
import { Input } from "~/components/ui/input"
import { cn } from "~/lib/utils"

export type PaidByPanelProps = {
  currency: string
  directory: Record<string, EditorPerson>
  dispatch: Dispatch<ExpenseEditorAction<File>>
  error?: string | null
  meId: string
  state: ExpenseEditorState<File>
}

export function PaidByPanel({
  currency,
  directory,
  dispatch,
  error,
  meId,
  state,
}: PaidByPanelProps) {
  const total = editorTotalMinor(state)
  const remaining = payerRemainingMinor(state)

  return (
    <div
      className="space-y-3 rounded-[10px] bg-muted/40 p-3"
      id="expense-payer-panel"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex rounded-md bg-muted p-0.5">
          <button
            aria-pressed={!state.multiplePayers}
            className={cn(
              "rounded-sm px-2.5 py-1 font-medium text-xs transition-colors",
              !state.multiplePayers
                ? "bg-card text-foreground shadow-[0_1px_2px_oklch(0.22_0.01_75/0.08)]"
                : "text-muted-foreground hover:text-foreground"
            )}
            onClick={() =>
              dispatch({ type: "setMultiplePayers", multiple: false })
            }
            type="button"
          >
            One person
          </button>
          <button
            aria-pressed={state.multiplePayers}
            className={cn(
              "rounded-sm px-2.5 py-1 font-medium text-xs transition-colors",
              state.multiplePayers
                ? "bg-card text-foreground shadow-[0_1px_2px_oklch(0.22_0.01_75/0.08)]"
                : "text-muted-foreground hover:text-foreground"
            )}
            onClick={() =>
              dispatch({ type: "setMultiplePayers", multiple: true })
            }
            type="button"
          >
            Multiple people
          </button>
        </div>
        {total !== null ? (
          <span className="text-muted-foreground text-xs">
            Total{" "}
            <Money
              amountMinor={total}
              className="text-foreground"
              currency={currency}
            />
          </span>
        ) : null}
      </div>

      {state.multiplePayers ? (
        <div className="space-y-2">
          {state.peopleIds.map((personId) => {
            const person = directory[personId]
            const payer = state.payers.find(
              (candidate) => candidate.personId === personId
            )
            return (
              <div className="flex items-center gap-2" key={personId}>
                <PersonAvatar
                  id={personId}
                  isPlaceholder={person?.isPlaceholder}
                  name={person?.name ?? "?"}
                  size="sm"
                />
                <span className="min-w-0 flex-1 truncate text-sm">
                  {personId === meId ? "You" : (person?.name ?? "Unknown")}
                </span>
                <Input
                  aria-describedby={error ? "expense-payer-error" : undefined}
                  aria-invalid={error ? true : undefined}
                  aria-label={`${person?.name ?? "Person"} paid`}
                  className={cn(
                    "h-8 w-24 text-right font-mono text-sm",
                    error && "border-destructive"
                  )}
                  inputMode="decimal"
                  onChange={(event) =>
                    dispatch({
                      type: "setPayerAmount",
                      personId,
                      amount: event.target.value,
                    })
                  }
                  placeholder="0.00"
                  value={payer?.amount ?? ""}
                />
              </div>
            )
          })}
          <div className="flex items-center justify-end gap-2 text-xs">
            {remaining > 0 ? (
              <span className="text-owe">
                <Money amountMinor={remaining} currency={currency} tone="owe" />{" "}
                left
              </span>
            ) : remaining < 0 ? (
              <span className="text-owe">
                <Money
                  amountMinor={-remaining}
                  currency={currency}
                  tone="owe"
                />{" "}
                over
              </span>
            ) : (
              <span className="text-owed">All assigned</span>
            )}
          </div>
          {error ? (
            <p
              className="flex items-center gap-1.5 text-destructive text-xs"
              id="expense-payer-error"
              tabIndex={-1}
            >
              <CircleAlert className="size-3.5 shrink-0" />
              {error}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="space-y-1">
          {state.peopleIds.map((personId) => {
            const person = directory[personId]
            const selected = state.payers[0]?.personId === personId
            return (
              <button
                aria-pressed={selected}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted",
                  selected &&
                    "bg-card shadow-[0_1px_2px_oklch(0.22_0.01_75/0.08)]"
                )}
                key={personId}
                onClick={() => dispatch({ type: "setPayer", personId })}
                type="button"
              >
                <PersonAvatar
                  id={personId}
                  isPlaceholder={person?.isPlaceholder}
                  name={person?.name ?? "?"}
                  size="sm"
                />
                <span className="min-w-0 flex-1 truncate">
                  {personId === meId ? "You" : (person?.name ?? "Unknown")}
                </span>
                {selected ? <Check className="size-4 text-primary" /> : null}
              </button>
            )
          })}
          {state.peopleIds.length === 0 ? (
            <p className="text-muted-foreground text-xs">Add someone first.</p>
          ) : null}
          {error ? (
            <p
              className="flex items-center gap-1.5 text-destructive text-xs"
              id="expense-payer-error"
              tabIndex={-1}
            >
              <CircleAlert className="size-3.5 shrink-0" />
              {error}
            </p>
          ) : null}
        </div>
      )}
    </div>
  )
}
