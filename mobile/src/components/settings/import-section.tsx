import type { GroupBody, ImportPreviewBody } from "@chipin/core/generated/model"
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
  importMappingTarget,
  importPayerLabel,
  importPreviewRows,
  initialImportMapping,
} from "@chipin/core/import-copy"
import { Ionicons } from "@expo/vector-icons"
import { useQueryClient } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useState } from "react"
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { ApiError } from "@/api/api-error"
import {
  BottomSheetModal,
  useSheetAction,
} from "@/components/bottom-sheet-modal"
import { Button, ButtonSkeleton } from "@/components/button"
import { useKeyboardHeight, useScrollToFocused } from "@/components/keyboard"
import { Notice } from "@/components/notice"
import { SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { TextField, TextFieldSkeleton } from "@/components/text-field"
import { useGetV1Me } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { CREATE_PLACEHOLDER } from "@/lib/settings-import"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { GroupField } from "./group-field"
import {
  importSplitwiseCsv,
  type PickedCsv,
  pickSplitwiseCsv,
  previewSplitwiseCsv,
} from "./import-api"
import { SettingsBlock, SettingsGroup, SettingsGroupSkeleton } from "./rows"

type Busy = "import" | "pick" | "preview" | null

const readError = (
  caught: unknown,
  fallback?: string,
  stage?: "preview" | "import"
) => {
  const apiError = caught instanceof ApiError ? caught : undefined
  return importApiError(
    apiError?.status,
    apiError?.data,
    describeError(caught, fallback),
    stage
  )
}

const CORRECTED_FILE_LABEL = "Choose a corrected CSV"

function ImportErrorNotice({ parts }: { parts: ImportErrorParts }) {
  const { colors } = useTheme()

  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        backgroundColor: colors.oweSoft,
        borderRadius: radii.card,
        gap: 4,
        padding: 14,
      }}
    >
      <AppText style={{ fontWeight: "700" }} tone="owe" variant="small">
        {parts.headline}
      </AppText>
      {parts.recovery ? (
        <AppText tone="owe" variant="small">
          {parts.recovery}
        </AppText>
      ) : null}
    </View>
  )
}

export function ImportSection({
  groups,
  initialGroupId,
}: {
  groups: readonly GroupBody[]
  initialGroupId: string
}) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const meQuery = useGetV1Me()
  const meId = successData(meQuery.data?.data)?.id ?? ""
  const [groupId, setGroupId] = useState(initialGroupId)
  const [groupOpenSignal, setGroupOpenSignal] = useState(0)
  const [file, setFile] = useState<PickedCsv | null>(null)
  const [preview, setPreview] = useState<ImportPreviewBody | null>(null)
  const [drafts, setDrafts] = useState<ImportMappingPerson[]>([])
  const [busy, setBusy] = useState<Busy>(null)
  const [error, setError] = useState<ImportErrorParts | null>(null)
  const [mappingColumn, setMappingColumn] = useState<string | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [fileRejected, setFileRejected] = useState(false)
  const [rejectedMapping, setRejectedMapping] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<{
    groupId: string
    groupName: string
    message: string
  } | null>(null)

  const group = groups.find((candidate) => candidate.id === groupId) ?? null
  const members = group?.members ?? []
  const selectingDisabled = busy !== null || preview !== null
  const issue = importMappingIssue(drafts)
  const mapping = importMappingBody(drafts)
  const mappingRejected =
    rejectedMapping !== null && rejectedMapping === JSON.stringify(mapping)

  const reset = () => {
    setFile(null)
    setPreview(null)
    setDrafts([])
    setError(null)
    setMappingColumn(null)
    setFileRejected(false)
    setRejectedMapping(null)
  }

  const chooseGroup = (nextId: string) => {
    if (nextId !== groupId) {
      setGroupId(nextId)
      setReceipt(null)
      reset()
    }
  }

  const readPreview = async (selected: PickedCsv) => {
    setBusy("preview")
    setError(null)
    try {
      const result = await previewSplitwiseCsv(groupId, selected)
      setPreview(result)
      setDrafts(initialImportMapping(result))
      setSheetOpen(true)
    } catch (caught) {
      const { correction, display } = readError(
        caught,
        "Could not read that file.",
        "preview"
      )
      setError(display)
      setFileRejected(correction !== null)
    } finally {
      setBusy(null)
    }
  }

  const chooseFile = async () => {
    if (busy || !groupId) {
      return
    }
    setBusy("pick")
    try {
      const picked = await pickSplitwiseCsv()
      if (!picked) {
        return
      }

      reset()
      setReceipt(null)
      setFile(picked)
      await readPreview(picked)
    } catch (caught) {
      setError(readError(caught, "Could not choose a file.").display)
    } finally {
      setBusy(null)
    }
  }

  const updateDraft = (column: string, patch: Partial<ImportMappingPerson>) => {
    setDrafts((current) =>
      current.map((draft) =>
        draft.column === column ? { ...draft, ...patch } : draft
      )
    )
  }

  const runImport = async () => {
    if (!file || !group || busy || issue || fileRejected || mappingRejected) {
      return
    }

    setBusy("import")
    setError(null)
    try {
      const count = await importSplitwiseCsv(group.id, file, mapping)
      setReceipt({
        groupId: group.id,
        groupName: group.name,
        message: importedLabel(count, preview?.payment_count ?? 0),
      })
      setSheetOpen(false)
    } catch (caught) {
      const { correction, display } = readError(caught)
      setError(display)
      if (correction === "file") {
        setFileRejected(true)
      }
      if (correction === "mapping" || correction === "file-or-mapping") {
        setRejectedMapping(JSON.stringify(mapping))
      }
    } finally {
      void queryClient.invalidateQueries()
      setBusy(null)
    }
  }

  const closeSheet = () => {
    if (busy === "import") {
      return
    }
    setSheetOpen(false)
  }

  const handleSheetDismissed = () => {
    if (fileRejected) {
      setPreview(null)
      return
    }
    reset()
  }

  return (
    <View>
      <SettingsGroup title="Import from Splitwise">
        <SettingsBlock>
          <GroupField
            disabled={selectingDisabled}
            groups={groups}
            label="Into group"
            onChange={chooseGroup}
            openSignal={groupOpenSignal}
            placeholder="Choose a group"
            value={groupId}
          />

          <View style={{ gap: 6 }}>
            <Button
              disabled={selectingDisabled || groupId === ""}
              label={
                busy === "preview"
                  ? "Reading the file\u2026"
                  : fileRejected
                    ? CORRECTED_FILE_LABEL
                    : "Choose a CSV file"
              }
              onPress={() => void chooseFile()}
            />
            <AppText tone="muted" variant="caption">
              {groupId === ""
                ? importChooseGroupHint
                : "Pick the CSV you exported from Splitwise. Nothing is imported until you confirm the people."}
            </AppText>
          </View>

          {error && !preview ? <ImportErrorNotice parts={error} /> : null}
          {file && !preview && !fileRejected && error ? (
            <Button
              disabled={busy !== null}
              label="Retry preview"
              onPress={() => void readPreview(file)}
              variant="secondary"
            />
          ) : null}
          {receipt ? (
            <View style={{ gap: 6 }}>
              <Notice
                message={`${receipt.message} into ${receipt.groupName}.`}
                tone="success"
              />
              <Button
                disabled={selectingDisabled}
                label="Open group"
                onPress={() =>
                  router.push({
                    params: { id: receipt.groupId },
                    pathname: "/group/[id]",
                  })
                }
                variant="secondary"
              />
            </View>
          ) : null}
        </SettingsBlock>
      </SettingsGroup>

      <BottomSheetModal
        onClose={closeSheet}
        onDismissed={handleSheetDismissed}
        visible={sheetOpen}
      >
        {preview ? (
          <PreviewSheet
            busy={busy}
            drafts={drafts}
            error={error}
            fileRejected={fileRejected}
            groupName={group?.name ?? "selected group"}
            issue={issue}
            mappingColumn={mappingColumn}
            mappingRejected={mappingRejected}
            meId={meId}
            members={members}
            onChangeGroup={() => {
              reset()
              setGroupOpenSignal((n) => n + 1)
            }}
            onChooseFile={() => void chooseFile()}
            onImport={() => void runImport()}
            onSelectMapping={(column) => setMappingColumn(column)}
            onUpdateDraft={updateDraft}
            preview={preview}
          />
        ) : null}
      </BottomSheetModal>
    </View>
  )
}

function PreviewSheet({
  busy,
  drafts,
  error,
  fileRejected,
  groupName,
  issue,
  mappingColumn,
  mappingRejected,
  meId,
  members,
  onChangeGroup,
  onChooseFile,
  onImport,
  onSelectMapping,
  onUpdateDraft,
  preview,
}: {
  busy: Busy
  drafts: readonly ImportMappingPerson[]
  error: ImportErrorParts | null
  fileRejected: boolean
  groupName: string
  issue: string | null
  mappingColumn: string | null
  mappingRejected: boolean
  meId: string
  members: readonly { id: string; is_placeholder: boolean; name: string }[]
  onChangeGroup: () => void
  onChooseFile: () => void
  onImport: () => void
  onSelectMapping: (column: string | null) => void
  onUpdateDraft: (column: string, patch: Partial<ImportMappingPerson>) => void
  preview: ImportPreviewBody
}) {
  const { colors } = useTheme()
  const { height } = useWindowDimensions()
  const runAfterClose = useSheetAction()
  const keyboardHeight = useKeyboardHeight()
  const { releaseOnBlur, remember, revealOnFocus, scrollRef } =
    useScrollToFocused(keyboardHeight)
  const importPending = busy === "import"
  const maxHeight = Math.max(
    240,
    Math.min(height * 0.85, height - keyboardHeight - 64)
  )

  const memberLabel = (draft: ImportMappingPerson) =>
    importMappingTarget(
      draft,
      (personId) => {
        const member = members.find((candidate) => candidate.id === personId)

        return member ? member.name : null
      },
      meId
    )

  const options = [
    ...members.map((member) => ({
      label: member.is_placeholder
        ? `${member.name} (placeholder)`
        : member.name,
      value: member.id,
    })),
    { label: "Create placeholder", value: CREATE_PLACEHOLDER },
  ]

  const previewRows = importPreviewRows(preview, (columns) =>
    importPayerLabel(
      columns,
      drafts,
      (personId) => {
        const member = members.find((candidate) => candidate.id === personId)

        return member ? member.name : null
      },
      meId
    )
  )

  return (
    <View style={{ paddingBottom: keyboardHeight }}>
      <SafeAreaView
        edges={["bottom", "left", "right"]}
        style={{
          alignSelf: "center",
          backgroundColor: colors.page,
          borderTopLeftRadius: 18,
          borderTopRightRadius: 18,
          maxHeight,
          maxWidth: 560,
          width: "100%",
        }}
      >
        <View style={{ gap: 4, paddingHorizontal: 20, paddingTop: 16 }}>
          <AppText variant="heading">Import preview</AppText>
          <AppText tone="muted" variant="caption">
            Nothing has been imported yet.
          </AppText>
          <View
            style={{
              alignItems: "center",
              flexDirection: "row",
              justifyContent: "space-between",
            }}
          >
            <AppText style={{ flex: 1 }} variant="small">
              {`Into ${groupName}`}
            </AppText>
            <Button
              disabled={importPending}
              label="Change"
              onPress={() => runAfterClose(onChangeGroup)}
              variant="ghost"
            />
          </View>
        </View>

        <ScrollView
          ref={scrollRef}
          keyboardShouldPersistTaps="handled"
          style={{ flexShrink: 1 }}
        >
          <View
            onLayout={remember("import-preview-content")}
            style={{ gap: 16, padding: 20, paddingTop: 8 }}
          >
            <View style={{ gap: 6 }}>
              <AppText tone="muted" variant="small">
                First rows
              </AppText>
              {previewRows.rows.map((row) => (
                <View
                  key={`${row.date}-${row.description}-${row.amount}-${row.paidBy}`}
                  style={{
                    flexDirection: "row",
                    gap: 8,
                    justifyContent: "space-between",
                  }}
                >
                  <AppText style={{ flex: 1 }} variant="small">
                    {row.date}
                  </AppText>
                  <View style={{ flex: 3, gap: 2 }}>
                    <AppText variant="small">{row.description}</AppText>
                    <AppText tone="muted" variant="caption">
                      {`paid by ${row.paidBy}`}
                    </AppText>
                  </View>
                  <AppText variant="small">{row.amount}</AppText>
                </View>
              ))}
              {previewRows.more ? (
                <AppText tone="muted" variant="caption">
                  {previewRows.more}
                </AppText>
              ) : null}
            </View>

            <View style={{ gap: 14 }}>
              <AppText tone="muted" variant="small">
                People
              </AppText>
              {drafts.map((draft) => (
                <View
                  key={draft.column}
                  onLayout={remember(
                    `draft-${draft.column}`,
                    "import-preview-content"
                  )}
                  style={{ gap: 6 }}
                >
                  <View
                    style={{
                      alignItems: "center",
                      flexDirection: "row",
                      gap: 8,
                    }}
                  >
                    <AppText style={{ flex: 1 }} variant="small">
                      {`${draft.column} \u2192 ${memberLabel(draft)}`}
                    </AppText>
                    {draft.mode === "placeholder" ? (
                      <View
                        style={{
                          backgroundColor: colors.accentSoft,
                          borderRadius: radii.card,
                          paddingHorizontal: 8,
                          paddingVertical: 2,
                        }}
                      >
                        <AppText tone="accent" variant="caption">
                          New
                        </AppText>
                      </View>
                    ) : null}
                  </View>
                  <Pressable
                    accessibilityLabel={`Who is ${draft.column}`}
                    accessibilityRole="button"
                    disabled={importPending}
                    onPress={() =>
                      onSelectMapping(
                        mappingColumn === draft.column ? null : draft.column
                      )
                    }
                    style={({ pressed }) => ({
                      alignItems: "center",
                      backgroundColor: colors.cardAlt,
                      borderColor: colors.border,
                      borderRadius: radii.control,
                      borderWidth: 1,
                      flexDirection: "row",
                      gap: 8,
                      minHeight: 48,
                      opacity: pressed ? 0.65 : 1,
                      paddingHorizontal: 12,
                    })}
                  >
                    <AppText style={{ flex: 1 }} variant="body">
                      {memberLabel(draft)}
                    </AppText>
                    <Ionicons
                      color={colors.muted}
                      name="chevron-expand"
                      size={18}
                    />
                  </Pressable>
                  {mappingColumn === draft.column ? (
                    <View
                      style={{
                        backgroundColor: colors.cardAlt,
                        borderColor: colors.border,
                        borderRadius: radii.control,
                        borderWidth: 1,
                        overflow: "hidden",
                      }}
                    >
                      {options.map((option) => {
                        const selected =
                          draft.mode === "placeholder"
                            ? option.value === CREATE_PLACEHOLDER
                            : option.value === draft.personId

                        return (
                          <Pressable
                            accessibilityLabel={option.label}
                            accessibilityRole="button"
                            disabled={importPending}
                            key={option.value}
                            onPress={() => {
                              if (option.value === CREATE_PLACEHOLDER) {
                                onUpdateDraft(draft.column, {
                                  mode: "placeholder",
                                })
                              } else {
                                onUpdateDraft(draft.column, {
                                  mode: "person",
                                  personId: option.value,
                                })
                              }
                              onSelectMapping(null)
                            }}
                            style={({ pressed }) => ({
                              alignItems: "center",
                              backgroundColor: pressed
                                ? colors.card
                                : "transparent",
                              flexDirection: "row",
                              gap: 8,
                              minHeight: 48,
                              paddingHorizontal: 12,
                            })}
                          >
                            <AppText style={{ flex: 1 }} variant="body">
                              {option.label}
                            </AppText>
                            {selected ? (
                              <Ionicons
                                color={colors.accent}
                                name="checkmark"
                                size={18}
                              />
                            ) : null}
                          </Pressable>
                        )
                      })}
                    </View>
                  ) : null}
                  {draft.mode === "placeholder" ? (
                    <View
                      onLayout={remember(
                        `field-${draft.column}`,
                        `draft-${draft.column}`
                      )}
                    >
                      <TextField
                        autoCapitalize="words"
                        editable={!importPending}
                        label="Placeholder name"
                        onBlur={releaseOnBlur(`field-${draft.column}`)}
                        onChangeText={(value) =>
                          onUpdateDraft(draft.column, {
                            placeholderName: value,
                          })
                        }
                        onFocus={revealOnFocus(`field-${draft.column}`)}
                        placeholder="Grandma"
                        value={draft.placeholderName}
                      />
                    </View>
                  ) : null}
                </View>
              ))}
            </View>
          </View>
        </ScrollView>

        <View
          style={{
            borderTopColor: colors.border,
            borderTopWidth: 1,
            gap: 10,
            padding: 20,
            paddingTop: 12,
          }}
        >
          {fileRejected ? null : (
            <AppText
              accessibilityLiveRegion="polite"
              tone="muted"
              variant="small"
            >
              {importMappingSummary(drafts)}
            </AppText>
          )}
          {issue ? (
            <AppText tone="owe" variant="caption">
              {issue}
            </AppText>
          ) : null}
          {error ? <ImportErrorNotice parts={error} /> : null}
          {fileRejected ? (
            <Button
              label={CORRECTED_FILE_LABEL}
              onPress={() => runAfterClose(onChooseFile)}
            />
          ) : (
            <Button
              disabled={busy !== null || Boolean(issue) || mappingRejected}
              label={
                importPending
                  ? "Importing\u2026"
                  : importButtonLabel(preview.row_count, preview.payment_count)
              }
              onPress={onImport}
            />
          )}
        </View>
      </SafeAreaView>
    </View>
  )
}

export function ImportSectionSkeleton() {
  return (
    <SettingsGroupSkeleton title={132}>
      <SettingsBlock>
        <TextFieldSkeleton label={72} />
        <View style={{ gap: 6 }}>
          <ButtonSkeleton />
          <View>
            <SkeletonText variant="caption" width="100%" />
            <SkeletonText variant="caption" width="60%" />
          </View>
        </View>
      </SettingsBlock>
    </SettingsGroupSkeleton>
  )
}
