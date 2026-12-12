import {
  SPLIT_METHOD_SENTENCE,
  type SplitMethod,
} from "@chipin/core/expense-editor"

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

const tokenClassName =
  "font-medium text-foreground underline decoration-border decoration-dotted underline-offset-4 hover:decoration-foreground"

export function SentenceSummary({
  activePanel,
  onTogglePanel,
  payerNames,
  splitMethod,
}: SentenceSummaryProps) {
  return (
    <p className="text-muted-foreground text-sm">
      Paid by{" "}
      <button
        aria-expanded={activePanel === "paid"}
        className={tokenClassName}
        onClick={() => onTogglePanel("paid")}
        type="button"
      >
        {nameList(payerNames)}
      </button>
      , split{" "}
      <button
        aria-expanded={activePanel === "split"}
        className={tokenClassName}
        onClick={() => onTogglePanel("split")}
        type="button"
      >
        {SPLIT_METHOD_SENTENCE[splitMethod]}
      </button>
      .
    </p>
  )
}
