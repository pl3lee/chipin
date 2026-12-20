import {
  type CompactBalanceAmount,
  type CompactBalance as CompactBalanceValue,
  commonRatesDate,
  compactBalance,
} from "@chipin/core/compact-balance"
import {
  type ConvertedAmount,
  toConvertedAmount,
} from "@chipin/core/conversion"
import {
  BALANCE_STATUS_SETTLED_UP,
  BALANCE_STATUS_YOU_ARE_OWED,
  BALANCE_STATUS_YOU_OWE,
} from "@chipin/core/friend"
import type {
  ConvertedBalancesBody,
  MoneyBody,
} from "@chipin/core/generated/model"
import { formatMoney } from "@chipin/core/money"
import { Ionicons } from "@expo/vector-icons"
import type { ReactNode } from "react"
import type { TextStyle, ViewStyle } from "react-native"
import { Platform, Pressable, View } from "react-native"
import { Money } from "@/components/money"
import { SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { ratesLabel } from "@/lib/conversion"
import { useTheme } from "@/theme/use-theme"

type BalanceTone = "muted" | "owe" | "owed"
type BalanceVariant = "caption" | "small"
const TOUCH_TARGET = Platform.OS === "android" ? 48 : 44

const lineFrame: ViewStyle = {
  alignItems: "flex-start",
  columnGap: 8,
  flexDirection: "row",
  flexWrap: "wrap",
  justifyContent: "space-between",
}

const rightText: TextStyle = {
  flexShrink: 1,
  maxWidth: "100%",
  textAlign: "right",
}

const lineTrailingText: TextStyle = {
  ...rightText,
  flexGrow: 1,
}

const showsRatesDate = (
  ratesDate: string,
  sharedRatesDate: string | null
): boolean => {
  const trimmed = ratesDate.trim()
  return (
    trimmed !== "" &&
    (sharedRatesDate === null || trimmed !== sharedRatesDate.trim())
  )
}

export const compactBalanceFor = (
  balances: readonly MoneyBody[] | null | undefined,
  converted: ConvertedBalancesBody | null | undefined
): CompactBalanceValue =>
  compactBalance(
    (balances ?? []).map((balance) => ({
      amountMinor: balance.amount_minor,
      currency: balance.currency,
    })),
    toConvertedAmount(converted)
  )

const statusWords = (direction: "owe" | "owed"): string =>
  direction === "owed" ? BALANCE_STATUS_YOU_ARE_OWED : BALANCE_STATUS_YOU_OWE

const originalsText = (amounts: readonly CompactBalanceAmount[]): string =>
  amounts
    .map((amount) => formatMoney(Math.abs(amount.amountMinor), amount.currency))
    .join(" + ")

const directionAmounts = (
  balance: CompactBalanceValue,
  direction: "owe" | "owed"
): readonly CompactBalanceAmount[] =>
  direction === "owed" ? balance.owed : balance.owe

function AmountList({
  amounts,
  tone,
  variant,
}: {
  amounts: readonly CompactBalanceAmount[]
  tone: BalanceTone
  variant: BalanceVariant
}) {
  return (
    <>
      {amounts.map((amount, index) => (
        <AppText
          key={`${amount.currency}-${amount.amountMinor}`}
          variant={variant}
        >
          {index > 0 ? (
            <AppText tone="muted" variant={variant}>
              {" + "}
            </AppText>
          ) : null}
          <Money
            amountMinor={Math.abs(amount.amountMinor)}
            currency={amount.currency}
            tone={tone}
            variant={variant}
          />
        </AppText>
      ))}
    </>
  )
}

function EstimateAmount({
  estimate,
  direction,
  variant,
}: {
  estimate: ConvertedAmount
  direction: "owe" | "owed"
  variant: BalanceVariant
}) {
  return (
    <>
      <AppText tone="muted" variant={variant}>
        {"≈ "}
      </AppText>
      <Money
        amountMinor={Math.abs(estimate.amountMinor)}
        currency={estimate.currency}
        tone={estimate.amountMinor === 0 ? "muted" : direction}
        variant={variant}
      />
    </>
  )
}

function LabeledAmountLine({
  label,
  accessibilityLabel,
  children,
}: {
  label: string
  accessibilityLabel: string
  children: ReactNode
}) {
  return (
    <View style={lineFrame}>
      <AppText
        accessibilityElementsHidden
        importantForAccessibility="no"
        tone="muted"
        variant="small"
      >
        {label}
      </AppText>
      <AppText
        accessibilityLabel={accessibilityLabel}
        style={lineTrailingText}
        variant="small"
      >
        {children}
      </AppText>
    </View>
  )
}

function DirectionLine({
  direction,
  amounts,
}: {
  direction: "owe" | "owed"
  amounts: readonly CompactBalanceAmount[]
}) {
  const label = statusWords(direction)
  return (
    <LabeledAmountLine
      accessibilityLabel={`${label} ${originalsText(amounts)}.`}
      label={label}
    >
      <AmountList amounts={amounts} tone={direction} variant="small" />
    </LabeledAmountLine>
  )
}

function EstimatedNetLine({
  estimate,
  showRatesDate,
}: {
  estimate: ConvertedAmount
  showRatesDate: boolean
}) {
  const direction =
    estimate.amountMinor > 0 ? "owed" : estimate.amountMinor < 0 ? "owe" : null
  const status = direction === null ? null : statusWords(direction)
  const amount = formatMoney(Math.abs(estimate.amountMinor), estimate.currency)
  const accessibilityLabel =
    status === null
      ? `Estimated net in ${estimate.currency}: ≈ ${amount}.`
      : `Estimated net in ${estimate.currency}: ${status} ≈ ${amount}.`
  return (
    <View style={{ gap: 2 }}>
      <View style={lineFrame}>
        <AppText
          accessibilityElementsHidden
          importantForAccessibility="no"
          tone="muted"
          variant="caption"
        >
          Estimated net
        </AppText>
        <AppText
          accessibilityLabel={accessibilityLabel}
          style={lineTrailingText}
          variant="caption"
        >
          {status === null ? null : (
            <AppText tone="muted" variant="caption">
              {`${status} `}
            </AppText>
          )}
          <AppText tone="muted" variant="caption">
            {"≈ "}
          </AppText>
          <Money
            amountMinor={Math.abs(estimate.amountMinor)}
            currency={estimate.currency}
            tone={direction ?? "muted"}
            variant="caption"
          />
        </AppText>
      </View>
      {showRatesDate ? (
        <AppText
          accessibilityLabel={ratesLabel(estimate.ratesDate.trim())}
          style={rightText}
          tone="muted"
          variant="caption"
        >
          {ratesLabel(estimate.ratesDate.trim())}
        </AppText>
      ) : null}
    </View>
  )
}

export function CompactBalance({
  align = "start",
  balance,
  sharedRatesDate = null,
  showDirectionWords = false,
  stacked = false,
  title,
  titleAccessibilityLabel,
}: {
  align?: "end" | "start"
  balance: CompactBalanceValue
  sharedRatesDate?: string | null
  showDirectionWords?: boolean
  stacked?: boolean
  title?: string
  titleAccessibilityLabel?: string
}) {
  const titleNode =
    title === undefined ? null : (
      <AppText
        accessibilityLabel={titleAccessibilityLabel}
        style={{ flexShrink: 1 }}
        variant="heading"
      >
        {title}
      </AppText>
    )

  if (balance.direction === "settled") {
    if (titleNode === null) {
      return (
        <AppText
          accessibilityLabel={BALANCE_STATUS_SETTLED_UP}
          style={{ textAlign: align === "end" ? "right" : "left" }}
          tone="muted"
          variant="small"
        >
          {BALANCE_STATUS_SETTLED_UP}
        </AppText>
      )
    }
    return (
      <View style={lineFrame}>
        {titleNode}
        <AppText
          accessibilityLabel={BALANCE_STATUS_SETTLED_UP}
          style={rightText}
          tone="muted"
          variant="small"
        >
          {BALANCE_STATUS_SETTLED_UP}
        </AppText>
      </View>
    )
  }

  if (balance.direction === "mixed") {
    return (
      <View style={{ gap: 3 }}>
        {titleNode}
        {balance.owed.length > 0 ? (
          <DirectionLine amounts={balance.owed} direction="owed" />
        ) : null}
        {balance.owe.length > 0 ? (
          <DirectionLine amounts={balance.owe} direction="owe" />
        ) : null}
        {balance.estimate === null ? null : (
          <EstimatedNetLine
            estimate={balance.estimate}
            showRatesDate={showsRatesDate(
              balance.estimate.ratesDate,
              sharedRatesDate
            )}
          />
        )}
      </View>
    )
  }

  const direction = balance.direction
  const status = statusWords(direction)
  const amounts = directionAmounts(balance, direction)
  const originals = originalsText(amounts)
  const estimate = balance.estimate
  const principalLabel =
    estimate === null
      ? `${status} ${originals}.`
      : `Estimated: ${status} ≈ ${formatMoney(
          Math.abs(estimate.amountMinor),
          estimate.currency
        )}.`
  const principalContent =
    estimate === null ? (
      <AmountList amounts={amounts} tone={direction} variant="small" />
    ) : (
      <EstimateAmount
        direction={direction}
        estimate={estimate}
        variant="small"
      />
    )
  const secondary =
    estimate === null ? null : (
      <AppText
        accessibilityLabel={`Original amounts ${originals}.`}
        style={{
          flexShrink: 1,
          maxWidth: "100%",
          textAlign: title === undefined || stacked ? "right" : "left",
        }}
        tone="muted"
        variant="caption"
      >
        <AmountList amounts={amounts} tone="muted" variant="caption" />
      </AppText>
    )
  const dateNode =
    estimate !== null && showsRatesDate(estimate.ratesDate, sharedRatesDate) ? (
      <AppText
        accessibilityLabel={ratesLabel(estimate.ratesDate.trim())}
        style={rightText}
        tone="muted"
        variant="caption"
      >
        {ratesLabel(estimate.ratesDate.trim())}
      </AppText>
    ) : null

  if (titleNode !== null) {
    if (stacked) {
      return (
        <View style={{ gap: 3 }}>
          {titleNode}
          <View style={{ alignItems: "flex-end", gap: 2 }}>
            <AppText
              accessibilityLabel={principalLabel}
              style={rightText}
              variant="small"
            >
              {principalContent}
            </AppText>
            {secondary}
            {dateNode}
          </View>
        </View>
      )
    }
    return (
      <View style={{ gap: 3 }}>
        <View style={lineFrame}>
          {titleNode}
          <AppText
            accessibilityLabel={principalLabel}
            style={lineTrailingText}
            variant="small"
          >
            {principalContent}
          </AppText>
        </View>
        {secondary}
        {dateNode}
      </View>
    )
  }

  const directionPrefix = showDirectionWords ? (
    <AppText tone="muted" variant="small">
      {`${status} `}
    </AppText>
  ) : null

  if (align === "end") {
    return (
      <View style={{ alignItems: "flex-end", gap: 2 }}>
        <AppText
          accessibilityLabel={principalLabel}
          style={rightText}
          variant="small"
        >
          {directionPrefix}
          {principalContent}
        </AppText>
        {secondary}
        {dateNode}
      </View>
    )
  }

  return (
    <View style={{ gap: 3 }}>
      {showDirectionWords ? (
        <LabeledAmountLine accessibilityLabel={principalLabel} label={status}>
          {principalContent}
        </LabeledAmountLine>
      ) : (
        <AppText
          accessibilityLabel={principalLabel}
          style={rightText}
          variant="small"
        >
          {principalContent}
        </AppText>
      )}
      {secondary}
      {dateNode}
    </View>
  )
}

export function CompactBalanceSkeleton({ title = false }: { title?: boolean }) {
  return (
    <View style={{ gap: 6 }}>
      <View style={lineFrame}>
        {title ? <SkeletonText variant="heading" width="45%" /> : null}
        <SkeletonText variant="small" width={title ? 64 : 96} />
      </View>
      <SkeletonText variant="caption" width="55%" />
    </View>
  )
}

export function CompactRatesNote({
  estimates,
  onPress,
}: {
  estimates: readonly (ConvertedAmount | null | undefined)[]
  onPress?: () => void
}) {
  const { colors } = useTheme()
  const date = commonRatesDate(estimates)
  if (date === null) {
    return null
  }
  const currencies = [
    ...new Set(
      estimates.flatMap((estimate) =>
        estimate &&
        estimate.ratesDate.trim() === date &&
        estimate.currency.trim() !== ""
          ? [estimate.currency.trim()]
          : []
      )
    ),
  ]
  if (currencies.length === 0) {
    return null
  }
  const label = `Estimated in ${currencies.join(" and ")} · ${ratesLabel(date)}`
  const content = (
    <View style={{ alignItems: "flex-start", flexDirection: "row", gap: 6 }}>
      <Ionicons
        accessible={false}
        aria-hidden
        color={colors.muted}
        importantForAccessibility="no"
        name="information-circle-outline"
        size={16}
      />
      <AppText style={{ flexShrink: 1 }} tone="muted" variant="small">
        {label}
      </AppText>
    </View>
  )
  if (onPress === undefined) {
    return content
  }
  return (
    <Pressable
      accessibilityHint="Shows rate details"
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        justifyContent: "center",
        minHeight: TOUCH_TARGET,
        opacity: pressed ? 0.65 : 1,
      })}
    >
      {content}
    </Pressable>
  )
}
