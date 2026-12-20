import { CircleStop, Repeat } from "lucide-react"

import { CategoryIcon } from "~/components/category-icon"
import { EmptyState } from "~/components/empty-state"
import { Money } from "~/components/money"
import { Button } from "~/components/ui/button"
import { Skeleton } from "~/components/ui/skeleton"
import { useExpenseEditor } from "~/features/expense-editor/editor-context"
import { SettingsSection } from "~/features/settings/settings-section"
import { useGetV1Recurring } from "~/generated/api/client"
import { successData } from "~/lib/api-response"

import { scheduleCadence } from "./recurring"
import { StopRecurringDialog } from "./stop-recurring-dialog"

export function RecurringTab() {
  const { openExpenseEditor } = useExpenseEditor()
  const recurringQuery = useGetV1Recurring()
  const schedules = successData(recurringQuery.data?.data)?.schedules ?? []

  return (
    <SettingsSection>
      {recurringQuery.isPending ? (
        <div className="space-y-2">
          {[0, 1].map((row) => (
            <div className="flex items-center gap-3" key={row}>
              <Skeleton className="size-8 rounded-[9px]" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-40 max-w-full" />
                <Skeleton className="h-3 w-52 max-w-full" />
              </div>
              <Skeleton className="h-8 w-16" />
            </div>
          ))}
        </div>
      ) : schedules.length === 0 ? (
        <div>
          <EmptyState
            className="border-0 bg-transparent"
            action={
              <Button onClick={() => openExpenseEditor()} type="button">
                Add an expense
              </Button>
            }
            description="Choose a repeat when you add or edit an expense and it will show up here."
            icon={Repeat}
            title="Nothing repeats yet"
          />
        </div>
      ) : (
        <ul className="divide-y divide-border border-border border-t">
          {schedules.map((schedule) => (
            <li
              className="flex flex-wrap items-start gap-3 py-4 sm:flex-nowrap sm:items-center"
              key={schedule.id}
            >
              <CategoryIcon category={schedule.template.category} />
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-sm">
                  {schedule.template.description || "Untitled expense"}
                </span>
                <span className="block text-muted-foreground text-xs">
                  {scheduleCadence(schedule.frequency, schedule.next_date)}
                  {schedule.template.group_name
                    ? ` · ${schedule.template.group_name}`
                    : " · Direct"}
                </span>
              </span>
              <span className="flex w-full min-w-0 flex-wrap items-center justify-between gap-2 sm:w-auto sm:flex-col sm:items-end">
                <Money
                  amountMinor={schedule.template.total_minor}
                  className="font-medium text-sm"
                  currency={schedule.template.currency}
                  tone="ink"
                />
                <StopRecurringDialog
                  schedule={{
                    amountMinor: schedule.template.total_minor,
                    currency: schedule.template.currency,
                    description: schedule.template.description,
                    id: schedule.id,
                    nextDate: schedule.next_date,
                  }}
                  trigger={
                    <Button className="h-11" type="button" variant="outline">
                      <CircleStop />
                      Stop
                    </Button>
                  }
                />
              </span>
            </li>
          ))}
        </ul>
      )}
    </SettingsSection>
  )
}
