import {
  type ConversionLegAmount,
  type ConversionLegScope,
  conversionDirectionLabels,
  conversionLegText,
} from "@chipin/core/conversion"
import type { LegBody } from "@chipin/core/generated/model"
import { ArrowRight } from "lucide-react"
import { Money } from "~/components/money"
import { PersonAvatar } from "~/components/person-avatar"

function LegAmount({
  mine,
  part,
}: {
  mine: boolean
  part: ConversionLegAmount
}) {
  return (
    <Money
      amountMinor={part.amountMinor}
      currency={part.currency}
      tone={
        part.direction === "settled" ? "muted" : mine ? part.direction : "ink"
      }
    />
  )
}

export function ConversionLegCard({
  detail = false,
  leg,
  meId,
  scope,
}: {
  detail?: boolean
  leg: LegBody
  meId: string
  scope: ConversionLegScope
}) {
  const text = conversionLegText(leg, meId, scope)
  const mine = leg.person.id === meId

  return (
    <div className="space-y-3 px-4 py-3">
      <div className="flex items-center gap-3">
        <PersonAvatar
          id={leg.person.id}
          isPlaceholder={leg.person.is_placeholder}
          name={leg.person.name}
          size="sm"
        />
        <span className="truncate font-medium text-sm">{text.title}</span>
      </div>
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <span className="block text-muted-foreground text-xs">
            {detail ? "Before" : "Now"}
          </span>
          <span className="block text-sm">
            {text.now.map((part, index) => (
              <span
                className="whitespace-nowrap"
                key={`${part.currency}-${part.direction}`}
              >
                {index > 0 ? (
                  <span className="text-muted-foreground"> + </span>
                ) : null}
                <span className="text-muted-foreground">
                  {conversionDirectionLabels[part.direction]}{" "}
                </span>
                <LegAmount mine={mine} part={part} />
              </span>
            ))}
          </span>
        </div>
        <ArrowRight className="size-4 shrink-0 self-center text-muted-foreground" />
        <div className="min-w-0 flex-1 space-y-1">
          <span className="block text-muted-foreground text-xs">
            {detail ? "After" : "After converting"}
          </span>
          <span className="block text-sm">
            <LegAmount mine={mine} part={text.after} />
          </span>
        </div>
      </div>
      {detail ? (
        <p className="border-border border-t pt-3 text-muted-foreground text-xs">
          {text.explanation}
        </p>
      ) : null}
    </div>
  )
}
