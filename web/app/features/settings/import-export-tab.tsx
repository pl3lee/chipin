import {
  type ImportErrorParts,
  type ImportMappingPerson,
  importButtonLabel,
  importChooseGroupHint,
  importErrorParts,
  importedLabel,
  importMappingBody,
  importMappingIssue,
  importMappingTarget,
  importPayerLabel,
  importPreviewRows,
  initialImportMapping,
} from "@chipin/core/import-copy"
import { useQueryClient } from "@tanstack/react-query"
import {
  ArrowDownToLine,
  ArrowLeftRight,
  FileSpreadsheet,
  Upload,
} from "lucide-react"
import { useRef, useState } from "react"
import { useNavigate, useSearchParams } from "react-router"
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
import { useGetV1Groups, useGetV1Me } from "~/generated/api/client"
import { successData } from "~/lib/api-response"
import { cn } from "~/lib/utils"

import {
  exportUrl,
  type ImportPreview,
  PLACEHOLDER_VALUE,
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
  const navigate = useNavigate()
  const meQuery = useGetV1Me()
  const meId = meQuery.data?.status === 200 ? meQuery.data.data.id : ""
  const groupsQuery = useGetV1Groups({ include_archived: true })
  const groups = successData(groupsQuery.data?.data)?.groups ?? []
  const [searchParams] = useSearchParams()
  const [groupId, setGroupId] = useState(() => searchParams.get("group") ?? "")
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [drafts, setDrafts] = useState<ImportMappingPerson[]>([])
  const [busy, setBusy] = useState<"import" | "preview" | null>(null)
  const [error, setError] = useState<ImportErrorParts | null>(null)
  const [exportGroupId, setExportGroupId] = useState("")
  const fileInput = useRef<HTMLInputElement | null>(null)
  const previewToken = useRef(0)

  const selectedGroup = groups.find((group) => group.id === groupId) ?? null
  const members = selectedGroup?.members ?? []
  const options = memberOptions(members)
  const groupLabel = (group: (typeof groups)[number]) =>
    group.archived_at ? `${group.name} (Archived)` : group.name
  const groupItems = groups.map((group) => ({
    label: groupLabel(group),
    value: group.id,
  }))
  const issue = importMappingIssue(drafts)

  const resetFile = () => {
    previewToken.current += 1
    setFile(null)
    setPreview(null)
    setDrafts([])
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
    const token = previewToken.current
    try {
      const result = await previewImport(groupId, next)
      if (previewToken.current !== token) {
        return
      }
      setPreview(result)
      setDrafts(initialImportMapping(result))
    } catch (previewError) {
      if (previewToken.current !== token) {
        return
      }
      setError(
        importErrorParts(
          (previewError as { data?: unknown }).data,
          errorMessage(previewError, "Could not read that file.")
        )
      )
    } finally {
      setBusy(null)
    }
  }

  const updateDraft = (index: number, patch: Partial<ImportMappingPerson>) => {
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
      setError({ headline: issue, recovery: "" })
      return
    }

    setBusy("import")
    setError(null)
    try {
      const count = await importCsv(groupId, file, importMappingBody(drafts))
      await queryClient.invalidateQueries()
      toast.success(
        importedLabel(preview?.row_count ?? count, preview?.payment_count ?? 0),
        {
          action: {
            label: "Open group",
            onClick: () => navigate(`/app/groups/${groupId}`),
          },
        }
      )
      setFile(null)
      setPreview(null)
      setDrafts([])
      if (fileInput.current) {
        fileInput.current.value = ""
      }
    } catch (importError) {
      setError(
        importErrorParts(
          (importError as { data?: unknown }).data,
          errorMessage(importError)
        )
      )
      void queryClient.invalidateQueries()
    } finally {
      setBusy(null)
    }
  }

  const errorNotice = error ? (
    <div
      className="rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-destructive text-sm"
      role="alert"
    >
      <p className="font-semibold">{error.headline}</p>
      {error.recovery ? <p>{error.recovery}</p> : null}
    </div>
  ) : null

  const changeGroup = () => {
    resetFile()
    const trigger = document.getElementById("import-group")
    trigger?.scrollIntoView({ block: "center" })
    trigger?.focus()
  }

  const previewRows = preview
    ? importPreviewRows(preview, (columns) =>
        importPayerLabel(
          columns,
          drafts,
          (personId) => {
            const member = members.find(
              (candidate) => candidate.id === personId
            )

            return member ? member.name : null
          },
          meId
        )
      )
    : null

  const memberName = (personId: string): string | null => {
    const member = members.find((candidate) => candidate.id === personId)

    return member ? member.name : null
  }

  const mappedLabel = (draft: ImportMappingPerson): string =>
    importMappingTarget(draft, memberName, meId)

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
              disabled={busy === "import"}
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
                  className: cn(
                    "cursor-pointer",
                    !groupId && "pointer-events-none opacity-50"
                  ),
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
                  {importChooseGroupHint}
                </span>
              )}
            </div>
          </div>

          {!preview ? errorNotice : null}

          {preview && (
            <div className="rounded-lg border border-border">
              <div className="border-border border-b border-dashed px-3 py-2.5">
                <p className="font-medium text-sm">Import preview</p>
                <p className="text-muted-foreground text-xs">
                  Nothing has been imported yet.
                </p>
              </div>
              <div className="flex items-center justify-between gap-2 border-border border-b border-dashed px-3 py-2.5">
                <p className="text-sm">
                  Into {selectedGroup?.name ?? "selected group"}
                </p>
                <Button
                  disabled={busy === "import"}
                  onClick={changeGroup}
                  size="sm"
                  variant="ghost"
                >
                  Change
                </Button>
              </div>
              {preview.sample_rows?.length ? (
                <div className="border-border border-b border-dashed px-3 py-2">
                  <p className="py-1 font-medium text-xs">First rows</p>
                  <ul className="divide-y divide-dashed divide-border">
                    {(previewRows?.rows ?? []).map((row) => (
                      <li
                        className="flex items-baseline justify-between gap-3 py-1.5 text-xs"
                        key={`${row.date}-${row.description}-${row.amount}-${row.paidBy}`}
                      >
                        <span className="flex min-w-0 items-baseline gap-3">
                          <span className="w-12 shrink-0 text-muted-foreground">
                            {row.date}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate">
                              {row.description}
                            </span>
                            <span className="block text-muted-foreground">
                              paid by {row.paidBy}
                            </span>
                          </span>
                        </span>
                        <span className="shrink-0">{row.amount}</span>
                      </li>
                    ))}
                  </ul>
                  {previewRows?.more ? (
                    <p className="py-1 text-muted-foreground text-xs">
                      {previewRows.more}
                    </p>
                  ) : null}
                </div>
              ) : null}
              <p className="px-3 pt-2.5 font-medium text-xs">People</p>
              <ul className="divide-y divide-dashed divide-border">
                {drafts.map((draft, index) => (
                  <li
                    className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center"
                    key={draft.column}
                  >
                    <span className="min-w-0 flex-1 truncate font-medium text-sm">
                      {draft.column} → {mappedLabel(draft)}
                      {draft.mode === "placeholder" ? (
                        <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-primary text-xs">
                          New
                        </span>
                      ) : null}
                    </span>
                    <Select
                      disabled={busy === "import"}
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
                        disabled={busy === "import"}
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
                {issue ? (
                  <p className="text-destructive text-xs">{issue}</p>
                ) : null}
                {errorNotice}
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button
                    disabled={busy !== null || Boolean(issue)}
                    onClick={() => void runImport()}
                    size="sm"
                  >
                    <ArrowDownToLine />
                    {busy === "import"
                      ? "Importing..."
                      : importButtonLabel(
                          preview.row_count,
                          preview.payment_count
                        )}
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
