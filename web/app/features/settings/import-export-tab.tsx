import { useQueryClient } from "@tanstack/react-query"
import {
  ArrowDownToLine,
  ArrowLeftRight,
  CheckCircle2,
  FileSpreadsheet,
  Upload,
} from "lucide-react"
import { useRef, useState } from "react"
import { Link, useSearchParams } from "react-router"
import { toast } from "sonner"

import { Button, buttonVariants } from "~/components/ui/button"
import { Input } from "~/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select"
import { errorMessage } from "~/features/shell/error-message"
import { useGetV1Groups } from "~/generated/api/client"
import { successData } from "~/lib/api-response"

import {
  exportUrl,
  type ImportPreview,
  initialMapping,
  type MappingDraft,
  mappingBody,
  mappingIssue,
  PLACEHOLDER_VALUE,
  previewSummary,
} from "./import-export"
import { importCsv, previewImport } from "./import-export-api"

const memberOptions = (
  members: { id: string; name: string; is_placeholder: boolean }[]
) =>
  members.map((member) => ({
    label: member.is_placeholder ? `${member.name} (placeholder)` : member.name,
    value: member.id,
  }))

export function ImportExportTab() {
  const queryClient = useQueryClient()
  const groupsQuery = useGetV1Groups({ include_archived: true })
  const groups = successData(groupsQuery.data?.data)?.groups ?? []
  const [searchParams] = useSearchParams()
  const [groupId, setGroupId] = useState(() => searchParams.get("group") ?? "")
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [drafts, setDrafts] = useState<MappingDraft[]>([])
  const [busy, setBusy] = useState<"import" | "preview" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [imported, setImported] = useState<{
    rowCount: number
    groupId: string
    paymentCount: number
  } | null>(null)
  const [exportGroupId, setExportGroupId] = useState("")
  const fileInput = useRef<HTMLInputElement | null>(null)

  const selectedGroup = groups.find((group) => group.id === groupId) ?? null
  const members = selectedGroup?.members ?? []
  const options = memberOptions(members)
  const groupLabel = (group: (typeof groups)[number]) =>
    group.archived_at ? `${group.name} (Archived)` : group.name
  const groupItems = groups.map((group) => ({
    label: groupLabel(group),
    value: group.id,
  }))
  const issue = mappingIssue(drafts)

  const resetFile = () => {
    setFile(null)
    setPreview(null)
    setDrafts([])
    setImported(null)
    setError(null)
    if (fileInput.current) {
      fileInput.current.value = ""
    }
  }

  const selectGroup = (value: string) => {
    setGroupId(value)
    resetFile()
  }

  const chooseFile = async (next: File | null) => {
    resetFile()
    if (!next) {
      return
    }
    setFile(next)
    setBusy("preview")
    try {
      const result = await previewImport(groupId, next)
      setPreview(result)
      setDrafts(initialMapping(result))
    } catch (previewError) {
      setError(`${errorMessage(previewError)} Nothing was imported. Fix the CSV and choose it again.`)
    } finally {
      setBusy(null)
    }
  }

  const updateDraft = (index: number, patch: Partial<MappingDraft>) => {
    setDrafts((current) =>
      current.map((draft, draftIndex) =>
        draftIndex === index ? { ...draft, ...patch } : draft
      )
    )
    setError(null)
  }

  const runImport = async () => {
    if (!file || !groupId) {
      return
    }
    if (issue) {
      setError(issue)
      return
    }

    setBusy("import")
    setError(null)
    try {
      const count = await importCsv(groupId, file, mappingBody(drafts))
      await queryClient.invalidateQueries()
      setImported({
        rowCount: preview?.row_count ?? count,
        groupId,
        paymentCount: preview?.payment_count ?? 0,
      })
      toast.success(
        `Imported ${count} ${count === 1 ? "entry" : "entries"} from Splitwise.`
      )
      setFile(null)
      setPreview(null)
      setDrafts([])
      if (fileInput.current) {
        fileInput.current.value = ""
      }
    } catch (importError) {
      setError(errorMessage(importError))
    } finally {
      setBusy(null)
    }
  }

  const errorNotice = error ? (
    <p
      className="rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-destructive text-sm"
      role="alert"
    >
      {error}
    </p>
  ) : null

  return (
    <div className="grid gap-6">
      <section className="overflow-hidden rounded-[10px] border border-border bg-card">
        <header className="flex items-start gap-2.5 border-border border-b border-dashed px-4 py-3.5">
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Upload className="size-4" />
          </span>
          <div>
            <h2 className="font-heading font-semibold text-lg tracking-tight">
              Import from Splitwise
            </h2>
          </div>
        </header>

        <div className="space-y-4 px-4 py-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <label
              className="font-medium text-sm sm:w-32"
              htmlFor="import-group"
            >
              Group
            </label>
            <Select
              items={groupItems}
              onValueChange={(value) => selectGroup(String(value))}
              value={groupId}
            >
              <SelectTrigger
                aria-label="Group to import into"
                className="w-full sm:w-72"
                id="import-group"
              >
                <SelectValue placeholder="Choose a group" />
              </SelectTrigger>
              <SelectContent>
                {groups.map((group) => (
                  <SelectItem key={group.id} value={group.id}>
                    {groupLabel(group)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <span className="font-medium text-sm sm:w-32">Splitwise CSV</span>
            <div className="flex flex-wrap items-center gap-2">
              <label
                className={buttonVariants({
                  className:
                    "cursor-pointer" +
                    (groupId ? "" : "pointer-events-none opacity-50"),
                  size: "sm",
                  variant: "outline",
                })}
                htmlFor="import-file"
              >
                <FileSpreadsheet />
                {file ? file.name : "Choose a CSV file"}
              </label>
              <input
                accept=".csv,text/csv"
                className="sr-only"
                disabled={!groupId || busy !== null}
                id="import-file"
                onChange={(event) =>
                  void chooseFile(event.target.files?.[0] ?? null)
                }
                ref={fileInput}
                type="file"
              />
              {busy === "preview" && (
                <span className="text-muted-foreground text-xs">
                  Reading the file...
                </span>
              )}
              {!groupId && (
                <span className="text-muted-foreground text-xs">
                  Choose a group before picking a CSV file.
                </span>
              )}
            </div>
          </div>

          {!preview ? errorNotice : null}

          {imported && (
            <p className="flex flex-wrap items-center gap-2 rounded-lg border border-owed/25 bg-owed/5 px-3 py-2 text-sm">
              <CheckCircle2 className="size-4 text-owed" />
              Imported {imported.rowCount - imported.paymentCount}{" "}
              {imported.rowCount - imported.paymentCount === 1 ? "expense" : "expenses"}
              {imported.paymentCount > 0 && ` and ${imported.paymentCount} ${imported.paymentCount === 1 ? "payment" : "payments"}`}. Balances and the activity feed are updated.
              <Link
                className="text-primary underline"
                to={`/app/groups/${imported.groupId}`}
              >
                Open group
              </Link>
            </p>
          )}

          {preview && (
            <div className="rounded-lg border border-border">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-border border-b border-dashed px-3 py-2.5">
                <p className="font-medium text-sm">Preview</p>
                <p className="text-muted-foreground text-xs">
                  Into {selectedGroup?.name ?? "selected group"} · {previewSummary(preview)}
                </p>
              </div>
              {preview.sample_rows?.length ? (
                <ul className="divide-y divide-dashed divide-border px-3 py-2">
                  {preview.sample_rows.map((row, index) => (
                    <li className="flex justify-between gap-3 py-1.5 text-xs" key={`${row.date}-${row.description}-${index}`}>
                      <span className="min-w-0 truncate text-muted-foreground">
                        {row.date} · {row.description}{row.is_payment ? " · Payment" : ""}
                      </span>
                      <span className="shrink-0">{row.cost} {row.currency}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              <ul className="divide-y divide-dashed divide-border">
                {drafts.map((draft, index) => (
                  <li
                    className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center"
                    key={draft.column}
                  >
                    <span className="min-w-0 flex-1 truncate font-medium text-sm">
                      {draft.column}
                    </span>
                    <Select
                      items={[
                        ...options,
                        {
                          label: "Create placeholder",
                          value: PLACEHOLDER_VALUE,
                        },
                      ]}
                      onValueChange={(value) => {
                        const next = String(value)
                        if (next === PLACEHOLDER_VALUE) {
                          updateDraft(index, { mode: "placeholder" })
                        } else {
                          updateDraft(index, {
                            mode: "person",
                            personId: next,
                          })
                        }
                      }}
                      value={
                        draft.mode === "person"
                          ? draft.personId
                          : PLACEHOLDER_VALUE
                      }
                    >
                      <SelectTrigger
                        aria-label={`Who is ${draft.column}`}
                        className="w-full sm:w-56"
                      >
                        <SelectValue placeholder="Choose a member" />
                      </SelectTrigger>
                      <SelectContent>
                        {options.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                        <SelectItem value={PLACEHOLDER_VALUE}>
                          Create placeholder
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    {draft.mode === "placeholder" && (
                      <Input
                        aria-label={`Placeholder name for ${draft.column}`}
                        className="w-full sm:w-48"
                        onChange={(event) =>
                          updateDraft(index, {
                            placeholderName: event.target.value,
                          })
                        }
                        placeholder="Placeholder name"
                        value={draft.placeholderName}
                      />
                    )}
                  </li>
                ))}
              </ul>
              <div className="flex flex-col gap-2 border-border border-t border-dashed px-3 py-2.5">
                {errorNotice}
                <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-muted-foreground text-xs">
                  {issue ??
                    "Rows become expenses; payment rows become recorded payments."}
                </p>
                <Button
                  disabled={busy !== null || Boolean(issue)}
                  onClick={() => void runImport()}
                  size="sm"
                >
                  <ArrowDownToLine />
                  {busy === "import" ? "Importing..." : "Import"}
                </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="overflow-hidden rounded-[10px] border border-border bg-card">
        <header className="flex items-start gap-2.5 border-border border-b border-dashed px-4 py-3.5">
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
            <ArrowLeftRight className="size-4" />
          </span>
          <div>
            <h2 className="font-heading font-semibold text-lg tracking-tight">
              Export
            </h2>
          </div>
        </header>

        <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center">
          <label className="font-medium text-sm sm:w-32" htmlFor="export-group">
            Group
          </label>
          <Select
            items={groupItems}
            onValueChange={(value) => setExportGroupId(String(value))}
            value={exportGroupId}
          >
            <SelectTrigger
              aria-label="Group to export"
              className="w-full sm:w-72"
              id="export-group"
            >
              <SelectValue placeholder="All expenses" />
            </SelectTrigger>
            <SelectContent>
              {groups.map((group) => (
                <SelectItem key={group.id} value={group.id}>
                  {groupLabel(group)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <a
            className={buttonVariants({
              className: "sm:ml-auto",
              variant: "outline",
            })}
            download
            href={exportUrl(exportGroupId || undefined)}
          >
            <ArrowDownToLine />
            Export CSV
          </a>
        </div>
      </section>
    </div>
  )
}
