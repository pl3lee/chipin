import type { GroupBody, ImportPreviewBody } from "@chipin/core/generated/model"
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
import { describeError } from "@/lib/errors"
import {
  CREATE_PLACEHOLDER,
  type ImportMappingDraft,
  importMappingBody,
  importMappingIssue,
  importPreviewSummary,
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
  const queryClient = useQueryClient()
  const [groupId, setGroupId] = useState(initialGroupId)
  const [file, setFile] = useState<PickedCsv | null>(null)
  const [preview, setPreview] = useState<ImportPreviewBody | null>(null)
  const [drafts, setDrafts] = useState<ImportMappingDraft[]>([])
  const [busy, setBusy] = useState<Busy>(null)
  const [error, setError] = useState<string | null>(null)
  const [imported, setImported] = useState<{
    rowCount: number
    groupId: string
    paymentCount: number
  } | null>(null)
  const [mappingColumn, setMappingColumn] = useState<string | null>(null)

  const group = groups.find((candidate) => candidate.id === groupId) ?? null
  const members = group?.members ?? []
  const issue = importMappingIssue(drafts)
  const mappingDraft = drafts.find((draft) => draft.column === mappingColumn)

  const reset = () => {
    setFile(null)
    setPreview(null)
    setDrafts([])
    setImported(null)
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
      setError(`${describeError(caught, "Could not read that file.")} Nothing was imported. Fix the CSV and choose it again.`)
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
      setFile(null)
      setPreview(null)
      setDrafts([])
      setImported({
        rowCount: preview?.row_count ?? count,
        groupId,
        paymentCount: preview?.payment_count ?? 0,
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

          {imported ? (
            <View
              style={{
                backgroundColor: colors.owedSoft,
                borderRadius: radii.card,
                padding: 14,
              }}
            >
              <AppText variant="small">
                {`Imported ${imported.rowCount - imported.paymentCount} ${
                  imported.rowCount - imported.paymentCount === 1 ? "expense" : "expenses"
                }${imported.paymentCount > 0 ? ` and ${imported.paymentCount} ${imported.paymentCount === 1 ? "payment" : "payments"}` : ""}. Balances and the activity feed are updated.`}
              </AppText>
              <Button
                label="Open group"
                onPress={() =>
                  router.push({
                    params: { id: imported.groupId },
                    pathname: "/group/[id]",
                  })
                }
                style={{ alignSelf: "flex-start" }}
                variant="ghost"
              />
            </View>
          ) : null}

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
                <AppText variant="heading">Preview</AppText>
                <AppText tone="muted" variant="caption">
                  {`Into ${group?.name ?? "selected group"} · ${importPreviewSummary(preview)}`}
                </AppText>
              </View>

              <View style={{ gap: 6, padding: 12 }}>
                {(preview.sample_rows ?? []).map((row, index) => (
                  <View key={`${row.date}-${row.description}-${index}`} style={{ flexDirection: "row", gap: 8, justifyContent: "space-between" }}>
                    <AppText numberOfLines={1} style={{ flex: 1 }} variant="small">
                      {`${row.date} · ${row.description}${row.is_payment ? " · Payment" : ""}`}
                    </AppText>
                    <AppText variant="small">{`${row.cost} ${row.currency}`}</AppText>
                  </View>
                ))}
              </View>

              <View style={{ gap: 14, padding: 12 }}>
                {drafts.map((draft) => (
                  <View key={draft.column} style={{ gap: 6 }}>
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
                {error ? <ErrorNotice message={error} /> : null}
                <Button
                  disabled={busy !== null || Boolean(issue)}
                  label={busy === "import" ? "Importing…" : "Import"}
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
