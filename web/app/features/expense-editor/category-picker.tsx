import { expenseCategories } from "@chipin/core/category"
import { Sparkles } from "lucide-react"
import { useMemo, useState } from "react"

import {
  CATEGORIES,
  CATEGORY_SECTION_LABELS,
  CategoryIcon,
} from "~/components/category-icon"
import { Button } from "~/components/ui/button"
import { Input } from "~/components/ui/input"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover"
import { cn } from "~/lib/utils"

export type EditorCategory = {
  id: string
  label: string
  section: string
  sectionLabel: string
}

export const fallbackCategories: readonly EditorCategory[] = expenseCategories(
  CATEGORIES
).map((category) => ({
  id: category.id,
  label: category.label,
  section: category.section,
  sectionLabel: CATEGORY_SECTION_LABELS[category.section],
}))

export type CategoryPickerProps = {
  categories: readonly EditorCategory[]
  errorId?: string
  onChange: (categoryId: string | null) => void
  picked: boolean
  value: string
}

export function CategoryPicker({
  categories,
  errorId,
  onChange,
  picked,
  value,
}: CategoryPickerProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const selected =
    categories.find((category) => category.id === value) ??
    fallbackCategories.find((category) => category.id === value) ??
    fallbackCategories.at(-1)

  const lower = query.trim().toLowerCase()
  const filtered = useMemo(
    () =>
      expenseCategories(categories).filter(
        (category) =>
          lower === "" ||
          category.label.toLowerCase().includes(lower) ||
          category.sectionLabel.toLowerCase().includes(lower)
      ),
    [categories, lower]
  )
  const sections = useMemo(() => {
    const map = new Map<string, EditorCategory[]>()
    for (const category of filtered) {
      const list = map.get(category.sectionLabel) ?? []
      list.push(category)
      map.set(category.sectionLabel, list)
    }
    return [...map.entries()]
  }, [filtered])

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger
        render={
          <Button
            aria-describedby={errorId}
            aria-invalid={errorId === undefined ? undefined : true}
            aria-label={`Category: ${selected?.label ?? "General"}`}
            className={cn(
              "size-11 shrink-0 rounded-[10px] border-border p-0",
              !picked && "border-dashed",
              errorId !== undefined && "border-destructive"
            )}
            title={
              picked
                ? `Category: ${selected?.label ?? "General"}`
                : `Suggested category: ${selected?.label ?? "General"}`
            }
            type="button"
            variant="outline"
          />
        }
      >
        <CategoryIcon category={value} size="md" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-2">
        <div className="px-1 pb-2">
          <Input
            aria-label="Search categories"
            autoFocus
            className="h-8"
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search categories"
            value={query}
          />
        </div>
        <button
          className={cn(
            "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-muted",
            !picked && "bg-muted/60 font-medium"
          )}
          onClick={() => {
            onChange(null)
            setOpen(false)
          }}
          type="button"
        >
          <Sparkles className="size-4 text-primary" />
          Let ChipIn guess
          {!picked ? (
            <span className="ml-auto text-muted-foreground text-xs">auto</span>
          ) : null}
        </button>
        <div className="max-h-72 overflow-y-auto pt-1">
          {sections.length === 0 ? (
            <p className="px-2 py-3 text-center text-muted-foreground text-sm">
              No category matches “{query}”.
            </p>
          ) : null}
          {sections.map(([sectionLabel, items]) => (
            <div className="pb-1" key={sectionLabel}>
              <p className="px-2 pt-1 pb-1 font-medium text-muted-foreground text-xs">
                {sectionLabel}
              </p>
              <div className="grid grid-cols-2 gap-0.5">
                {items.map((category) => (
                  <button
                    className={cn(
                      "flex items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-muted",
                      picked &&
                        category.id === value &&
                        "bg-accent text-accent-foreground"
                    )}
                    key={category.id}
                    onClick={() => {
                      onChange(category.id)
                      setOpen(false)
                    }}
                    type="button"
                  >
                    <CategoryIcon category={category.id} size="sm" />
                    <span className="truncate">{category.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
