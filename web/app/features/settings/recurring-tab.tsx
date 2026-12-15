import { useQueryClient } from "@tanstack/react-query"
import { CircleStop, Repeat } from "lucide-react"
import { toast } from "sonner"

import { CategoryIcon } from "~/components/category-icon"
import { EmptyState } from "~/components/empty-state"
import { Money } from "~/components/money"
import { Button } from "~/components/ui/button"
import { Skeleton } from "~/components/ui/skeleton"
import { useExpenseEditor } from "~/features/expense-editor/editor-context"
import { errorMessage } from "~/features/shell/error-message"
import {
  useDeleteV1RecurringByScheduleId,
  useGetV1Recurring,
} from "~/generated/api/client"
import { successData } from "~/lib/api-response"

import { scheduleCadence } from "./recurring"

export function RecurringTab() {
  const queryClient = useQueryClient()
  const { openExpenseEditor } = useExpenseEditor()
  const recurringQuery = useGetV1Recurring()
  const stopSchedule = useDeleteV1RecurringByScheduleId()
  const schedules = successData(recurringQuery.data?.data)?.schedules ?? []

  const stop = async (scheduleId: string, description: string) => {
    try {
      await stopSchedule.mutateAsync({ scheduleId })
      await queryClient.invalidateQueries()
      toast.success(`Stopped repeating "${description}".`)
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  return (
    <div className="grid gap-6">
      <section className="overflow-hidden rounded-[10px] border border-border bg-card">
        <header className="flex items-start gap-2.5 border-border border-b px-6 py-5">
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Repeat className="size-4" />
          </span>
          <div>
            <h2 className="font-heading font-semibold text-lg tracking-tight">
              Recurring expenses
            </h2>
          </div>
        </header>

        {recurringQuery.isPending ? (
          <div className="space-y-2 px-6 py-4">
            {[0, 1].map((row) => (
              <div className="flex items-center gap-3" key={row}>
                <Skeleton className="size-8 rounded-[9px]" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3 w-52" />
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
          <ul className="divide-y divide-border">
            {schedules.map((schedule) => (
              <li
                className="flex items-center gap-3 px-6 py-4"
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
                <span className="flex shrink-0 flex-col items-end gap-1.5">
                  <Money
                    amountMinor={schedule.template.total_minor}
                    className="font-medium text-sm"
                    currency={schedule.template.currency}
                    tone="ink"
                  />
                  <Button
                    className="h-11"
                    disabled={stopSchedule.isPending}
                    onClick={() =>
                      void stop(
                        schedule.id,
                        schedule.template.description || "this expense"
                      )
                    }
                    variant="outline"
                  >
                    <CircleStop />
                    Stop
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
