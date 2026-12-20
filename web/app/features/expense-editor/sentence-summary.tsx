import {
  SPLIT_METHOD_SENTENCE,
  type SplitMethod,
} from "@chipin/core/expense-editor"

import { ChevronDown } from "lucide-react"
import { Button } from "~/components/ui/button"

export type SentenceSummaryProps = {
  activePanel: "paid" | "split" | null
  onTogglePanel: (panel: "paid" | "split") => void
  payerNames: string[]
  splitMethod: SplitMethod
}

const nameList = (names: string[]) => {
  if (names.length === 0) {
    return "nobody"
  }
  if (names.length === 1) {
    return names[0]
  }
  if (names.length === 2) {
    return `${names[0]} and ${names[1]}`
  }

  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
}

export function SentenceSummary({
  activePanel,
  onTogglePanel,
  payerNames,
  splitMethod,
}: SentenceSummaryProps) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        aria-controls={
          activePanel === "paid" ? "expense-payer-panel" : undefined
        }
        aria-describedby="expense-paid-label"
        aria-expanded={activePanel === "paid"}
        className="min-h-11 max-w-full whitespace-normal text-left"
        onClick={() => onTogglePanel("paid")}
        size="sm"
        type="button"
        variant="outline"
      >
        <span
          aria-hidden
          className="text-muted-foreground"
          id="expense-paid-label"
        >
          Paid by
        </span>{" "}
        {nameList(payerNames)}
        <ChevronDown aria-hidden />
      </Button>
      <Button
        aria-controls={
          activePanel === "split" ? "expense-split-panel" : undefined
        }
        aria-describedby="expense-split-label"
        aria-expanded={activePanel === "split"}
        className="min-h-11 max-w-full whitespace-normal text-left"
        onClick={() => onTogglePanel("split")}
        size="sm"
        type="button"
        variant="outline"
      >
        <span
          aria-hidden
          className="text-muted-foreground"
          id="expense-split-label"
        >
          Split
        </span>{" "}
        {SPLIT_METHOD_SENTENCE[splitMethod]}
        <ChevronDown aria-hidden />
      </Button>
    </div>
  )
}
