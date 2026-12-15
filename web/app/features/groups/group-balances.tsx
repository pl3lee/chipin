import {
  type ConvertedAmount,
  toConvertedAmount,
} from "@chipin/core/conversion"
import type { GroupBalancesResponseBody } from "@chipin/core/generated/model"
import { canRemind, displayName } from "@chipin/core/person"
import { useQueryClient } from "@tanstack/react-query"
import { ArrowLeftRight, Bell, HandCoins } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { Money } from "~/components/money"
import { PersonAvatar } from "~/components/person-avatar"
import { Button } from "~/components/ui/button"
import { ApproxAmount } from "~/features/conversion/approx-amount"
import { holdsConvertibleBalance } from "~/features/conversion/conversion"
import { ConvertDialog } from "~/features/conversion/convert-dialog"
import { errorMessage } from "~/features/shell/error-message"
import { usePostV1Reminders } from "~/generated/api/client"
import {
  type CurrencyTotal,
  type DebtLine,
  memberNet,
  toDebtLines,
} from "./group-balance"

export type GroupBalancesProps = {
  balances: GroupBalancesResponseBody
  defaultCurrency: string
  groupId: string
  groupName: string
  meId: string
  onRecordPayment: (personId: string) => void
}

function MemberBalances({
  converted,
  isMe,
  totals,
}: {
  converted: ConvertedAmount | null
  isMe: boolean
  totals: CurrencyTotal[]
}) {
  if (totals.length === 0) {
    return (
      <span className="text-muted-foreground text-sm">
        {isMe ? "are settled up" : "is settled up"}
      </span>
    )
  }

  return (
    <span className="flex flex-col items-end gap-0.5">
      {totals.map((total) => {
        const positive = total.amountMinor > 0
        const words = isMe
          ? positive
            ? "are owed "
            : "owe "
          : positive
            ? "is owed "
            : "owes "

        return (
          <span className="text-sm" key={total.currency}>
            <span className="text-muted-foreground">{words}</span>
            <Money
              amountMinor={Math.abs(total.amountMinor)}
              className="font-medium"
              currency={total.currency}
              tone={isMe ? (positive ? "owed" : "owe") : "muted"}
            />
          </span>
        )
      })}
      <ApproxAmount converted={converted} />
    </span>
  )
}

function DebtRow({
  debt,
  meId,
  onRecordPayment,
  reminding,
  onRemind,
}: {
  debt: DebtLine
  meId: string
  onRecordPayment: (personId: string) => void
  reminding: boolean
  onRemind: (personId: string) => void
}) {
  const iOwe = debt.from.id === meId
  const owesMe = debt.to.id === meId

  return (
    <li className="py-2.5">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="min-w-0 flex-1 truncate">
          {iOwe ? (
            <>
              <span className="text-muted-foreground">You owe </span>
              <span className="font-medium">{displayName(debt.to, meId)}</span>
            </>
          ) : owesMe ? (
            <>
              <span className="font-medium">
                {displayName(debt.from, meId)}
              </span>
              <span className="text-muted-foreground"> owes you</span>
            </>
          ) : (
            <>
              <span className="font-medium">
                {displayName(debt.from, meId)}
              </span>
              <span className="text-muted-foreground"> owes </span>
              <span className="font-medium">{displayName(debt.to, meId)}</span>
            </>
          )}
        </span>
        <Money
          amountMinor={debt.amountMinor}
          className="shrink-0 font-medium text-sm"
          currency={debt.currency}
          tone={iOwe ? "owe" : owesMe ? "owed" : "muted"}
        />
      </div>
      {iOwe || owesMe ? (
        <div className="mt-1.5 flex flex-wrap justify-end gap-2">
          {owesMe && canRemind(debt.from) ? (
            <Button
              className="min-h-11"
              disabled={reminding}
              onClick={() => onRemind(debt.from.id)}
              size="sm"
              variant="ghost"
            >
              <Bell />
              Remind
            </Button>
          ) : null}
          <Button
            aria-label={`Settle up with ${displayName(iOwe ? debt.to : debt.from, meId)}`}
            className="min-h-11"
            onClick={() => onRecordPayment(iOwe ? debt.to.id : debt.from.id)}
            size="sm"
            variant="outline"
          >
            <HandCoins />
            Settle up
          </Button>
        </div>
      ) : null}
    </li>
  )
}

export function GroupBalances({
  balances,
  defaultCurrency,
  groupId,
  groupName,
  meId,
  onRecordPayment,
}: GroupBalancesProps) {
  const queryClient = useQueryClient()
  const remindMutation = usePostV1Reminders()
  const [remindingId, setRemindingId] = useState<string | null>(null)
  const [convertOpen, setConvertOpen] = useState(false)
  const members = balances.members ?? []
  const debts = toDebtLines(balances.debts)
  const simplified = balances.simplified

  const remind = async (personId: string, name: string) => {
    setRemindingId(personId)
    try {
      await remindMutation.mutateAsync({
        data: { group_id: groupId, person_id: personId },
      })
      await queryClient.invalidateQueries()
      toast.success(`Reminder sent to ${name}.`)
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setRemindingId(null)
    }
  }

  return (
    <div className="grid gap-8">
      <section>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-heading font-semibold text-lg tracking-tight">
            Balances
          </h2>
          {holdsConvertibleBalance(members, defaultCurrency) ? (
            <Button
              onClick={() => setConvertOpen(true)}
              size="sm"
              variant="outline"
            >
              <ArrowLeftRight />
              Convert balances
            </Button>
          ) : null}
        </div>
        <ul className="mt-2 divide-y divide-dashed divide-border">
          {members.map((member) => {
            const isMe = member.person.id === meId

            return (
              <li
                className="flex items-center gap-3 py-2.5"
                key={member.person.id}
              >
                <PersonAvatar
                  id={member.person.id}
                  isPlaceholder={member.person.is_placeholder}
                  name={member.person.name}
                  size="sm"
                />
                <span className="min-w-0 flex-1 truncate text-sm">
                  {displayName(member.person, meId)}
                </span>
                <MemberBalances
                  converted={toConvertedAmount(member.converted)}
                  isMe={isMe}
                  totals={memberNet(members, member.person.id)}
                />
              </li>
            )
          })}
        </ul>
      </section>

      <section>
        <h2 className="font-heading font-semibold text-lg tracking-tight">
          Debts
        </h2>
        {simplified ? (
          <p className="mt-1 text-muted-foreground text-sm">
            Netted across the group, so the fewest payments settle everyone.
          </p>
        ) : null}
        {debts.length === 0 ? (
          <p className="mt-3 text-muted-foreground text-sm">
            Nobody owes anybody.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-dashed divide-border">
            {debts.map((debt) => (
              <DebtRow
                debt={debt}
                key={`${debt.from.id}-${debt.to.id}-${debt.currency}`}
                meId={meId}
                onRecordPayment={onRecordPayment}
                onRemind={(personId) => {
                  void remind(personId, displayName(debt.from, meId))
                }}
                reminding={remindingId === debt.from.id}
              />
            ))}
          </ul>
        )}
      </section>

      <ConvertDialog
        defaultCurrency={defaultCurrency}
        meId={meId}
        onClose={() => setConvertOpen(false)}
        open={convertOpen}
        scope={{ groupId, name: groupName }}
      />
    </div>
  )
}
