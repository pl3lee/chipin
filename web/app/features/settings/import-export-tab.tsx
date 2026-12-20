import {
  type ImportErrorParts,
  type ImportMappingPerson,
  importApiError,
  importButtonLabel,
  importChooseGroupHint,
  importedLabel,
  importMappingBody,
  importMappingIssue,
  importMappingSummary,
  importPayerLabel,
  importPreviewRows,
  initialImportMapping,
} from "@chipin/core/import-copy"
import { useQueryClient } from "@tanstack/react-query"
import { ArrowDownToLine, FileSpreadsheet } from "lucide-react"
import { useLayoutEffect, useRef, useState } from "react"
import { Link, useSearchParams } from "react-router"

import { Button, buttonVariants } from "~/components/ui/button"
import { Input } from "~/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select"
import { SettingsSection } from "~/features/settings/settings-section"
import { errorMessage } from "~/features/shell/error-message"
import { useGetV1Groups, useGetV1Me } from "~/generated/api/client"
import { successData } from "~/lib/api-response"
import { ApiError } from "~/lib/orval-fetch"

import {
  exportUrl,
  type ImportPreview,
  PLACEHOLDER_VALUE,
} from "./import-export"
import { importCsv, previewImport } from "./import-export-api"

const wrappingSelectTrigger =
  "w-full min-w-0 whitespace-normal data-[size=default]:h-auto data-[size=default]:min-h-11 data-[size=default]:sm:h-auto"
const wrappingSelectValue = "wrap-anywhere line-clamp-none! min-w-0"
const wrappingSelectContent = "max-w-(--available-width) min-w-0"
const wrappingSelectItem =
  "min-h-11 [&>div]:wrap-anywhere [&>div]:min-w-0 [&>div]:shrink [&>div]:whitespace-normal"

const memberOptions = (
  members: { id: string; name: string; is_placeholder: boolean }[]
) =>
  members.map((member) => ({
    label: member.is_placeholder ? `${member.name} (placeholder)` : member.name,
    value: member.id,
  }))

export function ImportExportTab() {
  const queryClient = useQueryClient()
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
  const [rejected, setRejected] = useState<"file" | { mapping: string } | null>(
    null
  )
  const [receipt, setReceipt] = useState<{
    groupId: string
    groupName: string
    label: string
  } | null>(null)
  const [exportGroupId, setExportGroupId] = useState("")
  const fileInput = useRef<HTMLInputElement | null>(null)
  const correctedFileButton = useRef<HTMLButtonElement>(null)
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
  const mapping = importMappingBody(drafts)
  const mappingKey = JSON.stringify(mapping)
  const needsCorrectedFile = rejected === "file"
  const submissionRejected =
    rejected === "file" || rejected?.mapping === mappingKey

  useLayoutEffect(() => {
    if (needsCorrectedFile && busy === null) {
      correctedFileButton.current?.focus()
    }
  }, [busy, needsCorrectedFile])

  const resetFile = () => {
    previewToken.current += 1
    setFile(null)
    setPreview(null)
    setDrafts([])
    setError(null)
    setRejected(null)
    setBusy(null)
    if (fileInput.current) {
      fileInput.current.value = ""
    }
  }

  const selectGroup = (value: string) => {
    if (value === groupId) {
      return
    }
    setGroupId(value)
    setReceipt(null)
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
      const apiError = previewError instanceof ApiError ? previewError : null
      const { correction, display } = importApiError(
        apiError?.status,
        apiError?.data,
        errorMessage(previewError, "Could not read that file."),
        "preview"
      )
      setError(display)
      if (correction !== null) {
        setRejected("file")
      }
    } finally {
      if (previewToken.current === token) {
        setBusy(null)
      }
    }
  }

  const updateDraft = (index: number, patch: Partial<ImportMappingPerson>) => {
    setDrafts((current) =>
      current.map((draft, draftIndex) =>
        draftIndex === index ? { ...draft, ...patch } : draft
      )
    )
    if (rejected === null) {
      setError(null)
    }
  }

  const runImport = async () => {
    if (!file || !selectedGroup || !preview || busy || submissionRejected) {
      return
    }
    if (issue) {
      setError({ headline: issue, recovery: "" })
      return
    }

    setBusy("import")
    setError(null)
    try {
      const count = await importCsv(groupId, file, mapping)
      setReceipt({
        groupId,
        groupName: selectedGroup.name,
        label:
          count === preview.row_count
            ? importedLabel(count, preview.payment_count)
            : `Imported ${count} ${count === 1 ? "entry" : "entries"}`,
      })
      resetFile()
      void queryClient.invalidateQueries()
    } catch (importError) {
      const apiError = importError instanceof ApiError ? importError : null
      const { correction, display } = importApiError(
        apiError?.status,
        apiError?.data,
        errorMessage(importError)
      )
      setError(display)
      setRejected(
        correction === "file-or-mapping" || correction === "mapping"
          ? { mapping: mappingKey }
          : correction
      )
      void queryClient.invalidateQueries()
    } finally {
      setBusy(null)
    }
  }

  const errorNotice =
    error && (rejected === null || submissionRejected) ? (
      <div
        className="rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-destructive text-sm"
        role="alert"
      >
        <p className="font-semibold">{error.headline}</p>
        {error.recovery ? <p>{error.recovery}</p> : null}
      </div>
    ) : null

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

  return (
    <>
      <SettingsSection title="Import from Splitwise">
        <div className="space-y-4">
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
                className={`${wrappingSelectTrigger} sm:w-72`}
                id="import-group"
              >
                <SelectValue
                  className={wrappingSelectValue}
                  placeholder="Choose a group"
                />
              </SelectTrigger>
              <SelectContent
                alignItemWithTrigger={false}
                className={wrappingSelectContent}
              >
                {groups.map((group) => (
                  <SelectItem
                    className={wrappingSelectItem}
                    key={group.id}
                    value={group.id}
                  >
                    {groupLabel(group)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <span className="font-medium text-sm sm:w-32">Splitwise CSV</span>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Button
                className="h-auto min-h-11 max-w-full whitespace-normal"
                disabled={!groupId || busy !== null}
                onClick={() => fileInput.current?.click()}
                ref={
                  needsCorrectedFile && !preview
                    ? correctedFileButton
                    : undefined
                }
                size="sm"
                type="button"
                variant={needsCorrectedFile && !preview ? "default" : "outline"}
              >
                <FileSpreadsheet />
                <span className="min-w-0">
                  {needsCorrectedFile && !preview
                    ? "Choose corrected CSV"
                    : file
                      ? "Choose another CSV"
                      : "Choose a CSV file"}
                </span>
              </Button>
              <input
                accept=".csv,text/csv"
                aria-label="Splitwise CSV file"
                className="hidden"
                disabled={!groupId || busy !== null}
                id="import-file"
                onChange={(event) => {
                  const selectedFile = event.target.files?.[0]
                  if (selectedFile) {
                    setReceipt(null)
                    void chooseFile(selectedFile)
                  }
                }}
                ref={fileInput}
                type="file"
              />
              {file ? (
                <span className="wrap-anywhere min-w-0 max-w-full text-muted-foreground text-xs">
                  {file.name}
                </span>
              ) : null}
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
          {file && error && !preview && !needsCorrectedFile ? (
            <Button
              className="h-auto min-h-11 max-w-full whitespace-normal"
              onClick={() => void chooseFile(file)}
              type="button"
              variant="outline"
            >
              Retry preview
            </Button>
          ) : null}
          <div role="status">
            {receipt ? (
              <p className="font-medium text-sm">{receipt.label}</p>
            ) : null}
          </div>
          {receipt ? (
            <Link
              className={buttonVariants({
                className: "h-auto min-h-11 max-w-full whitespace-normal",
                variant: "outline",
              })}
              to={`/app/groups/${receipt.groupId}`}
            >
              <span className="min-w-0">Open {receipt.groupName}</span>
            </Link>
          ) : null}
        </div>

        {preview && (
          <div className="mt-6 border-border border-t pt-4">
            <p className="font-medium text-sm">Import preview</p>
            <p className="text-muted-foreground text-xs">
              Nothing has been imported yet.
            </p>
            {preview.sample_rows?.length ? (
              <div className="mt-4 border-border border-t pt-4">
                <p className="pb-1 font-medium text-xs">First rows</p>
                <ul className="divide-y divide-border">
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
                          <span className="block">{row.description}</span>
                          <span className="block text-muted-foreground">
                            paid by {row.paidBy}
                          </span>
                        </span>
                      </span>
                      <span className="shrink-0 font-mono tabular-nums">
                        {row.amount}
                      </span>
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
            <div className="mt-4 border-border border-t pt-4">
              <p className="pb-1 font-medium text-xs">People</p>
              <ul className="divide-y divide-border">
                {drafts.map((draft, index) => (
                  <li
                    className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center"
                    key={draft.column}
                  >
                    <span className="min-w-0 flex-1 font-medium text-sm">
                      {draft.column} (in file)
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
                        className={`${wrappingSelectTrigger} sm:w-56`}
                      >
                        <SelectValue
                          className={wrappingSelectValue}
                          placeholder="Choose a member"
                        />
                      </SelectTrigger>
                      <SelectContent
                        alignItemWithTrigger={false}
                        className={wrappingSelectContent}
                      >
                        {options.map((option) => (
                          <SelectItem
                            className={wrappingSelectItem}
                            key={option.value}
                            value={option.value}
                          >
                            {option.label}
                          </SelectItem>
                        ))}
                        <SelectItem
                          className={wrappingSelectItem}
                          value={PLACEHOLDER_VALUE}
                        >
                          Create placeholder
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    {draft.mode === "placeholder" && (
                      <Input
                        aria-label={`Placeholder name for ${draft.column}`}
                        className="min-h-11 w-full sm:w-48"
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
            </div>
            <div className="mt-4 flex flex-col gap-2 border-border border-t pt-4">
              {!needsCorrectedFile ? (
                <p className="text-muted-foreground text-xs" role="status">
                  {importMappingSummary(drafts)}
                </p>
              ) : null}
              {issue ? (
                <p className="text-destructive text-xs">{issue}</p>
              ) : null}
              {errorNotice}
              <div className="flex flex-wrap items-center justify-end gap-2">
                {needsCorrectedFile ? (
                  <Button
                    className="h-auto min-h-11 max-w-full whitespace-normal"
                    onClick={() => fileInput.current?.click()}
                    ref={correctedFileButton}
                    size="sm"
                    type="button"
                  >
                    <FileSpreadsheet />
                    <span className="min-w-0">Choose corrected CSV</span>
                  </Button>
                ) : null}
                <Button
                  className="h-auto min-h-11 max-w-full whitespace-normal"
                  disabled={
                    busy !== null || Boolean(issue) || submissionRejected
                  }
                  onClick={() => void runImport()}
                  size="sm"
                  variant={needsCorrectedFile ? "outline" : "default"}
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
      </SettingsSection>

      <SettingsSection title="Export">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <label className="font-medium text-sm sm:w-32" htmlFor="export-group">
            From
          </label>
          <Select
            items={groupItems}
            onValueChange={(value) => setExportGroupId(String(value))}
            value={exportGroupId}
          >
            <SelectTrigger
              aria-label="Export from"
              className={`${wrappingSelectTrigger} sm:w-72`}
              id="export-group"
            >
              <SelectValue
                className={wrappingSelectValue}
                placeholder="All expenses"
              />
            </SelectTrigger>
            <SelectContent
              alignItemWithTrigger={false}
              className={wrappingSelectContent}
            >
              {groups.map((group) => (
                <SelectItem
                  className={wrappingSelectItem}
                  key={group.id}
                  value={group.id}
                >
                  {groupLabel(group)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <a
            className={buttonVariants({
              className:
                "h-auto min-h-11 max-w-full whitespace-normal sm:ml-auto",
              variant: "outline",
            })}
            download
            href={exportUrl(exportGroupId || undefined)}
          >
            <ArrowDownToLine />
            Export CSV
          </a>
        </div>
      </SettingsSection>
    </>
  )
}
