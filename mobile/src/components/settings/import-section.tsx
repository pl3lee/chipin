import type { GroupBody, ImportPreviewBody } from "@chipin/core/generated/model"
import {
  importButtonLabel,
  importedLabel,
  splitImportError,
} from "@chipin/core/import-copy"
import { Ionicons } from "@expo/vector-icons"
import { useQueryClient } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useState } from "react"
import { Pressable, View } from "react-native"
import { Button, ButtonSkeleton } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { TextField, TextFieldSkeleton } from "@/components/text-field"
import { useToast } from "@/components/toast"
import { useGetV1Me } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import {
  CREATE_PLACEHOLDER,
  type ImportMappingDraft,
  importMappingBody,
  importMappingIssue,
  initialImportMapping,
} from "@/lib/settings-import"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { ChoiceSheet } from "./choice-sheet"
import { GroupField } from "./group-field"
import {
  importSplitwiseCsv,
  type PickedCsv,
  pickSplitwiseCsv,
  previewSplitwiseCsv,
} from "./import-api"
import { SettingsBlock, SettingsGroup, SettingsGroupSkeleton } from "./rows"

type Busy = "import" | "preview" | null

export function ImportSection({
  groups,
  initialGroupId,
}: {
  groups: readonly GroupBody[]
  initialGroupId: string
}) {
  const { colors } = useTheme()
  const router = useRouter()
  const toast = useToast()
  const queryClient = useQueryClient()
  const meQuery = useGetV1Me()
  const meId = successData(meQuery.data?.data)?.id ?? ""
  const [groupId, setGroupId] = useState(initialGroupId)
  const [file, setFile] = useState<PickedCsv | null>(null)
  const [preview, setPreview] = useState<ImportPreviewBody | null>(null)
  const [drafts, setDrafts] = useState<ImportMappingDraft[]>([])
  const [busy, setBusy] = useState<Busy>(null)
  const [error, setError] = useState<string | null>(null)
  const [mappingColumn, setMappingColumn] = useState<string | null>(null)

  const group = groups.find((candidate) => candidate.id === groupId) ?? null
  const members = group?.members ?? []
  const issue = importMappingIssue(drafts)
  const mappingDraft = drafts.find((draft) => draft.column === mappingColumn)

  const reset = () => {
    setFile(null)
    setPreview(null)
    setDrafts([])
    setError(null)
    setMappingColumn(null)
  }

  const chooseGroup = (nextId: string) => {
    setGroupId(nextId)
    reset()
  }

  const chooseFile = async () => {
    if (busy) {
      return
    }
    try {
      const picked = await pickSplitwiseCsv()
      if (!picked) {
        return
      }

      reset()
      setFile(picked)
      setBusy("preview")
      const result = await previewSplitwiseCsv(groupId, picked)
      setPreview(result)
      setDrafts(initialImportMapping(result))
    } catch (caught) {
      setError(describeError(caught, "Could not read that file."))
    } finally {
      setBusy(null)
    }
  }

  const updateDraft = (column: string, patch: Partial<ImportMappingDraft>) => {
    setDrafts((current) =>
      current.map((draft) =>
        draft.column === column ? { ...draft, ...patch } : draft
      )
    )
    setError(null)
  }

  const runImport = async () => {
    if (!file || !groupId || busy) {
      return
    }
    if (issue) {
      setError(issue)
      return
    }

    setBusy("import")
    setError(null)
    try {
      const count = await importSplitwiseCsv(
        groupId,
        file,
        importMappingBody(drafts)
      )
      await queryClient.invalidateQueries()
      const rowCount = preview?.row_count ?? count
      const paymentCount = preview?.payment_count ?? 0
      setFile(null)
      setPreview(null)
      setDrafts([])
      toast.show({
        actions: [
          {
            label: "Open group",
            onPress: () =>
              router.push({ params: { id: groupId }, pathname: "/group/[id]" }),
          },
        ],
        check: true,
        message: importedLabel(rowCount, paymentCount),
      })
    } catch (caught) {
      setError(describeError(caught))
    } finally {
      setBusy(null)
    }
  }

  const memberLabel = (draft: ImportMappingDraft) => {
    if (draft.mode === "placeholder") {
      return draft.placeholderName.trim() || "Create placeholder"
    }
    if (draft.personId !== "" && draft.personId === meId) {
      return "you"
    }

    const member = members.find((candidate) => candidate.id === draft.personId)
    return member
      ? member.is_placeholder
        ? `${member.name} (placeholder)`
        : member.name
      : "Choose a member"
  }

  const options = [
    ...members.map((member) => ({
      label: member.is_placeholder
        ? `${member.name} (placeholder)`
        : member.name,
      value: member.id,
    })),
    { label: "Create placeholder", value: CREATE_PLACEHOLDER },
  ]

  return (
    <>
      <SettingsGroup title="Import from Splitwise">
        <SettingsBlock>
          <GroupField
            groups={groups}
            label="Into group"
            onChange={chooseGroup}
            placeholder="Choose a group"
            value={groupId}
          />

          <View style={{ gap: 6 }}>
            <Button
              disabled={busy !== null || groupId === ""}
              label={
                busy === "preview"
                  ? "Reading the file…"
                  : (file?.name ?? "Choose a CSV file")
              }
              onPress={() => void chooseFile()}
              variant="secondary"
            />
            <AppText tone="muted" variant="caption">
              {groupId === ""
                ? "Choose a group before picking a CSV file."
                : "Pick the CSV you exported from Splitwise. Nothing is imported until you confirm the people below."}
            </AppText>
          </View>

          {error && !preview ? <ErrorNotice message={error} /> : null}

          {preview ? (
            <View
              style={{
                borderColor: colors.border,
                borderRadius: radii.card,
                borderWidth: 1,
                overflow: "hidden",
              }}
            >
              <View
                style={{
                  borderBottomColor: colors.border,
                  borderBottomWidth: 1,
                  gap: 2,
                  padding: 12,
                }}
              >
                <AppText variant="heading">Import preview</AppText>
                <AppText tone="muted" variant="caption">
                  Nothing has been imported yet.
                </AppText>
              </View>

              <View
                style={{
                  alignItems: "center",
                  borderBottomColor: colors.border,
                  borderBottomWidth: 1,
                  flexDirection: "row",
                  justifyContent: "space-between",
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                }}
              >
                <AppText variant="small">
                  {group ? `Into ${group.name}` : "Into selected group"}
                </AppText>
                <Button label="Change" onPress={reset} variant="ghost" />
              </View>

              <View style={{ gap: 6, padding: 12 }}>
                <AppText tone="muted" variant="small">
                  First rows
                </AppText>
                {(preview.sample_rows ?? []).slice(0, 3).map((row) => (
                  <View
                    key={`${row.date}-${row.description}-${row.cost}-${row.paid_by}`}
                    style={{
                      flexDirection: "row",
                      gap: 8,
                      justifyContent: "space-between",
                    }}
                  >
                    <AppText
                      numberOfLines={1}
                      style={{ flex: 1 }}
                      variant="small"
                    >
                      {`${row.date} · ${row.description} · paid by ${row.paid_by}`}
                    </AppText>
                    <AppText variant="small">{`${row.cost} ${row.currency}`}</AppText>
                  </View>
                ))}
                {preview.row_count >
                Math.min(3, (preview.sample_rows ?? []).length) ? (
                  <AppText tone="muted" variant="caption">
                    {`+ ${preview.row_count - Math.min(3, (preview.sample_rows ?? []).length)} more`}
                  </AppText>
                ) : null}
              </View>

              <View style={{ gap: 14, padding: 12 }}>
                <AppText tone="muted" variant="small">
                  People
                </AppText>
                {drafts.map((draft) => (
                  <View key={draft.column} style={{ gap: 6 }}>
                    <View
                      style={{
                        alignItems: "center",
                        flexDirection: "row",
                        gap: 8,
                      }}
                    >
                      <AppText style={{ flex: 1 }} variant="small">
                        {`${draft.column} → ${memberLabel(draft)}`}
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
                    <AppText tone="muted" variant="small">
                      {`Who is "${draft.column}"?`}
                    </AppText>
                    <Pressable
                      accessibilityLabel={`Who is ${draft.column}`}
                      accessibilityRole="button"
                      onPress={() => setMappingColumn(draft.column)}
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
                    {draft.mode === "placeholder" ? (
                      <TextField
                        autoCapitalize="words"
                        label="Placeholder name"
                        onChangeText={(value) =>
                          updateDraft(draft.column, { placeholderName: value })
                        }
                        placeholder="Grandma"
                        value={draft.placeholderName}
                      />
                    ) : null}
                  </View>
                ))}
              </View>

              <View
                style={{
                  borderTopColor: colors.border,
                  borderTopWidth: 1,
                  gap: 10,
                  padding: 12,
                }}
              >
                <AppText tone={issue ? "owe" : "muted"} variant="caption">
                  {issue ??
                    "Rows become expenses; payment rows become recorded payments."}
                </AppText>
                {error ? (
                  <View
                    style={{
                      backgroundColor: colors.oweSoft,
                      borderRadius: radii.card,
                      gap: 4,
                      padding: 14,
                    }}
                  >
                    <AppText
                      style={{ fontWeight: "700" }}
                      tone="owe"
                      variant="small"
                    >
                      {splitImportError(error).title}
                    </AppText>
                    {splitImportError(error).body ? (
                      <AppText tone="owe" variant="small">
                        {splitImportError(error).body}
                      </AppText>
                    ) : null}
                  </View>
                ) : null}
                <Button
                  disabled={busy !== null || Boolean(issue)}
                  label={
                    busy === "import"
                      ? "Importing…"
                      : importButtonLabel(
                          preview.row_count,
                          preview.payment_count
                        )
                  }
                  onPress={() => void runImport()}
                />
              </View>
            </View>
          ) : null}
        </SettingsBlock>
      </SettingsGroup>

      <ChoiceSheet
        onClose={() => setMappingColumn(null)}
        onSelect={(value) => {
          if (!mappingColumn) {
            return
          }
          if (value === CREATE_PLACEHOLDER) {
            updateDraft(mappingColumn, { mode: "placeholder" })
          } else {
            updateDraft(mappingColumn, { mode: "person", personId: value })
          }
        }}
        options={options}
        title={mappingColumn ? `Who is "${mappingColumn}"?` : "Choose a member"}
        value={
          mappingDraft?.mode === "placeholder"
            ? CREATE_PLACEHOLDER
            : (mappingDraft?.personId ?? "")
        }
        visible={mappingColumn !== null}
      />
    </>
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
