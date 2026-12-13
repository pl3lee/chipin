import {
  type ConversionLegAmount,
  type ConversionLegScope,
  conversionLegText,
} from "@chipin/core/conversion"
import type { LegBody } from "@chipin/core/generated/model"
import { ArrowRight } from "lucide-react"
import { Money } from "~/components/money"
import { PersonAvatar } from "~/components/person-avatar"

function LegAmount({ part }: { part: ConversionLegAmount }) {
  return (
    <Money
      amountMinor={part.amountMinor}
      currency={part.currency}
      tone={part.direction === "settled" ? "muted" : part.direction}
    />
  )
}

export function ConversionLegCard({
  leg,
  meId,
  scope,
}: {
  leg: LegBody
  meId: string
  scope: ConversionLegScope
}) {
  const text = conversionLegText(leg, meId, scope)

  return (
    <div className="space-y-3 rounded-lg border border-border px-4 py-3">
      <div className="flex items-center gap-3">
        <PersonAvatar
          id={leg.person.id}
          isPlaceholder={leg.person.is_placeholder}
          name={leg.person.name}
          size="sm"
        />
        <span className="truncate font-medium text-sm">{text.title}</span>
      </div>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <span className="block text-muted-foreground text-xs">Now</span>
          {text.now.map((part) => (
            <span className="block text-sm" key={part.currency}>
              <span className="text-muted-foreground">{part.word} </span>
              <LegAmount part={part} />
            </span>
          ))}
        </div>
        <ArrowRight className="mt-5 size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1 space-y-1">
          <span className="block text-muted-foreground text-xs">
            After converting
          </span>
          <span className="block text-sm">
            <LegAmount part={text.after} />
          </span>
        </div>
      </div>
      <p className="border-border border-t pt-3 text-muted-foreground text-xs">
        {text.explanation}
      </p>
    </div>
  )
}
