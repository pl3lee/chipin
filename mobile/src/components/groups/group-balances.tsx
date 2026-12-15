import { toConvertedAmount } from "@chipin/core/conversion"
import type {
  ConvertedBalancesBody,
  GroupBalancesResponseBody,
} from "@chipin/core/generated/model"
import { canRemind, displayName } from "@chipin/core/person"
import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import type { ViewStyle } from "react-native"
import { Pressable, View } from "react-native"
import { Avatar } from "@/components/avatar"
import { ConvertedAmount } from "@/components/conversion/converted-amount"
import { Divider } from "@/components/divider"
import { Money } from "@/components/money"
import { SectionLabel, SectionLabelSkeleton } from "@/components/section-label"
import {
  SkeletonBlock,
  SkeletonCircle,
  SkeletonText,
} from "@/components/skeleton"
import { AppText } from "@/components/text"
import { useToast } from "@/components/toast"
import { usePostV1Reminders } from "@/generated/api/client"
import { type CurrencyAmount, outstandingBalances } from "@/lib/balance"
import { describeError } from "@/lib/errors"
import { groupDebts } from "@/lib/group-debts"
import { askPushPermission } from "@/notifications/push-devices"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const SECTIONS_GAP = 24
const MEMBER_ROW: ViewStyle = {
  alignItems: "flex-start",
  flexDirection: "row",
  gap: 12,
  paddingVertical: 10,
}
const MEMBER_AVATAR_SIZE = 30
const TRAILING_GAP = 2
const DEBT_ROW: ViewStyle = {
  alignItems: "center",
  flexDirection: "row",
  gap: 8,
  paddingVertical: 10,
}
const DEBT_LINE: ViewStyle = {
  alignItems: "baseline",
  flex: 1,
  flexDirection: "row",
  gap: 8,
}
const DEBT_ACTIONS: ViewStyle = {
  alignItems: "center",
  flexDirection: "row",
  gap: 8,
  justifyContent: "flex-end",
}
const DEBT_ACTION_HEIGHT = 44

const settledWords = (isMe: boolean) =>
  isMe ? "are settled up" : "is settled up"

function MemberBalances({
  converted,
  isMe,
  totals,
}: {
  converted?: ConvertedBalancesBody | null
  isMe: boolean
  totals: readonly CurrencyAmount[]
}) {
  if (totals.length === 0) {
    return (
      <AppText tone="muted" variant="small">
        {settledWords(isMe)}
      </AppText>
    )
  }

  return (
    <View style={{ alignItems: "flex-end", gap: TRAILING_GAP }}>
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
          <AppText key={total.currency} variant="small">
            <AppText tone="muted" variant="small">
              {words}
            </AppText>
            <Money
              amountMinor={Math.abs(total.amountMinor)}
              currency={total.currency}
              tone={isMe ? (positive ? "owed" : "owe") : "muted"}
              variant="small"
            />
          </AppText>
        )
      })}
      <ConvertedAmount
        converted={toConvertedAmount(converted)}
        direction={isMe ? "sentence" : undefined}
        directionWords={
          isMe
            ? undefined
            : converted && converted.amount_minor !== 0
              ? converted.amount_minor > 0
                ? "is owed"
                : "owes"
              : undefined
        }
      />
    </View>
  )
}

export function GroupBalances({
  balances,
  groupId,
  meId,
  onRecordPayment,
}: {
  balances: GroupBalancesResponseBody
  groupId: string
  meId: string
  onRecordPayment: (personId: string) => void
}) {
  const { colors } = useTheme()
  const queryClient = useQueryClient()
  const toast = useToast()
  const remind = usePostV1Reminders()
  const [remindingId, setRemindingId] = useState<string | null>(null)

  const members = balances.members ?? []
  const debts = groupDebts(balances.debts)
  const simplified = balances.simplified

  const sendReminder = async (personId: string, name: string) => {
    setRemindingId(personId)
    try {
      await remind.mutateAsync({
        data: { group_id: groupId, person_id: personId },
      })
      void queryClient.invalidateQueries()
      void askPushPermission()
      toast.show({ check: true, message: `Reminder sent to ${name}.` })
    } catch (error) {
      toast.show({ message: describeError(error) })
    } finally {
      setRemindingId(null)
    }
  }

  return (
    <View style={{ gap: SECTIONS_GAP }}>
      <View>
        <SectionLabel>Balances</SectionLabel>
        {members.length === 0 ? (
          <AppText tone="muted" variant="small">
            Nobody is in this group yet.
          </AppText>
        ) : (
          members.map((member, index) => {
            const isMe = member.person.id === meId

            return (
              <View key={member.person.id}>
                {index > 0 ? <Divider /> : null}
                <View
                  collapsable={false}
                  style={MEMBER_ROW}
                  testID="member-balance"
                >
                  <Avatar
                    id={member.person.id}
                    isPlaceholder={member.person.is_placeholder}
                    name={member.person.name}
                    size={MEMBER_AVATAR_SIZE}
                  />
                  <AppText
                    numberOfLines={1}
                    style={{ flex: 1 }}
                    variant="small"
                  >
                    {displayName(member.person, meId)}
                  </AppText>
                  <MemberBalances
                    converted={member.converted}
                    isMe={isMe}
                    totals={outstandingBalances(member.balances)}
                  />
                </View>
              </View>
            )
          })
        )}
      </View>

      <View>
        <SectionLabel>Debts</SectionLabel>
        {simplified ? (
          <AppText tone="muted" variant="small">
            Netted across the group, so the fewest payments settle everyone.
          </AppText>
        ) : null}

        {debts.length === 0 ? (
          <AppText tone="muted" variant="small">
            Nobody owes anybody.
          </AppText>
        ) : (
          debts.map((debt, index) => {
            const iOwe = debt.from.id === meId
            const owesMe = debt.to.id === meId
            const counterpart = iOwe ? debt.to : debt.from

            return (
              <View key={`${debt.from.id}-${debt.to.id}-${debt.currency}`}>
                {index > 0 ? <Divider /> : null}
                <View style={DEBT_ROW}>
                  <View
                    collapsable={false}
                    style={DEBT_LINE}
                    testID="debt-line"
                  >
                    <AppText
                      numberOfLines={2}
                      style={{ flex: 1 }}
                      variant="small"
                    >
                      {iOwe ? (
                        <AppText tone="muted" variant="small">
                          You owe{" "}
                        </AppText>
                      ) : null}
                      <AppText
                        style={{ fontFamily: "Geist_500Medium" }}
                        variant="small"
                      >
                        {displayName(
                          iOwe || owesMe ? counterpart : debt.from,
                          meId
                        )}
                      </AppText>
                      {iOwe ? null : owesMe ? (
                        <AppText tone="muted" variant="small">
                          {" owes you"}
                        </AppText>
                      ) : (
                        <AppText tone="muted" variant="small">
                          {" owes "}
                          <AppText
                            style={{ fontFamily: "Geist_500Medium" }}
                            variant="small"
                          >
                            {displayName(debt.to, meId)}
                          </AppText>
                        </AppText>
                      )}
                    </AppText>
                    <Money
                      amountMinor={debt.amountMinor}
                      currency={debt.currency}
                      tone={iOwe ? "owe" : owesMe ? "owed" : "muted"}
                      variant="small"
                    />
                  </View>

                  {iOwe || owesMe ? (
                    <View style={DEBT_ACTIONS}>
                      {owesMe && canRemind(debt.from) ? (
                        <Pressable
                          accessibilityRole="button"
                          disabled={remindingId === debt.from.id}
                          onPress={() => {
                            void sendReminder(
                              debt.from.id,
                              displayName(debt.from, meId)
                            )
                          }}
                          style={({ pressed }) => ({
                            justifyContent: "center",
                            minHeight: DEBT_ACTION_HEIGHT,
                            opacity:
                              pressed || remindingId === debt.from.id ? 0.6 : 1,
                            paddingHorizontal: 8,
                          })}
                        >
                          <AppText tone="accent" variant="small">
                            {remindingId === debt.from.id
                              ? "Sending…"
                              : "Remind"}
                          </AppText>
                        </Pressable>
                      ) : null}
                      <Pressable
                        accessibilityLabel={`Settle up with ${displayName(iOwe ? debt.to : debt.from, meId)}`}
                        accessibilityRole="button"
                        onPress={() =>
                          onRecordPayment(iOwe ? debt.to.id : debt.from.id)
                        }
                        style={({ pressed }) => ({
                          borderColor: colors.border,
                          borderRadius: radii.control,
                          borderWidth: 1,
                          justifyContent: "center",
                          minHeight: DEBT_ACTION_HEIGHT,
                          opacity: pressed ? 0.6 : 1,
                          paddingHorizontal: 12,
                        })}
                      >
                        <AppText tone="accent" variant="small">
                          Settle up
                        </AppText>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              </View>
            )
          })
        )}
      </View>
    </View>
  )
}

export function GroupBalancesSkeleton() {
  return (
    <View style={{ gap: SECTIONS_GAP }}>
      <View>
        <SectionLabelSkeleton width={70} />
        {[0, 1, 2].map((line) => (
          <View key={`member-skeleton-${line}`}>
            {line > 0 ? <Divider /> : null}
            <View style={MEMBER_ROW}>
              <SkeletonCircle size={MEMBER_AVATAR_SIZE} />
              <View style={{ flex: 1 }}>
                <SkeletonText variant="small" width="45%" />
              </View>
              <View style={{ alignItems: "flex-end", gap: TRAILING_GAP }}>
                <SkeletonText variant="small" width={92} />
              </View>
            </View>
          </View>
        ))}
      </View>

      <View>
        <SectionLabelSkeleton width={50} />
        <SkeletonText variant="small" width="85%" />
        {[0, 1].map((line) => (
          <View key={`debt-skeleton-${line}`}>
            {line > 0 ? <Divider /> : null}
            <View style={DEBT_ROW}>
              <View style={DEBT_LINE}>
                <View style={{ flex: 1 }}>
                  <SkeletonText variant="small" width="70%" />
                </View>
                <SkeletonText variant="small" width={62} />
              </View>
              <View style={DEBT_ACTIONS}>
                <SkeletonBlock
                  height={DEBT_ACTION_HEIGHT}
                  radius={radii.control}
                  width={124}
                />
              </View>
            </View>
          </View>
        ))}
      </View>
    </View>
  )
}
