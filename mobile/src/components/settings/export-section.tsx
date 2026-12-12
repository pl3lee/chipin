import type { GroupBody } from "@chipin/core/generated/model"
import { useState } from "react"
import { View } from "react-native"
import { Button, ButtonSkeleton } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { TextFieldSkeleton } from "@/components/text-field"
import { describeError } from "@/lib/errors"

import { ALL_GROUPS, GroupField } from "./group-field"
import { exportExpensesCsv, shareCsv } from "./import-api"
import { SettingsBlock, SettingsGroup, SettingsGroupSkeleton } from "./rows"

export function ExportSection({
  groups,
  initialGroupId = ALL_GROUPS,
}: {
  groups: readonly GroupBody[]
  initialGroupId?: string
}) {
  const [groupId, setGroupId] = useState(initialGroupId)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const runExport = async () => {
    setBusy(true)
    setError(null)
    try {
      const csv = await exportExpensesCsv(groupId)
      await shareCsv(csv.fileName, csv.text)
    } catch (caught) {
      setError(describeError(caught, "Could not export the CSV."))
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingsGroup title="Export">
      <SettingsBlock>
        <GroupField
          allLabel="All expenses"
          groups={groups}
          label="From"
          onChange={setGroupId}
          value={groupId}
        />
        <View style={{ gap: 6 }}>
          <Button
            disabled={busy}
            label={busy ? "Preparing…" : "Export CSV"}
            onPress={() => void runExport()}
            variant="secondary"
          />
          <AppText tone="muted" variant="caption">
            Opens the share sheet with a Splitwise-compatible CSV of that group,
            or of every expense.
          </AppText>
        </View>
        {error ? <ErrorNotice message={error} /> : null}
      </SettingsBlock>
    </SettingsGroup>
  )
}

export function ExportSectionSkeleton() {
  return (
    <SettingsGroupSkeleton title={44}>
      <SettingsBlock>
        <TextFieldSkeleton label={32} />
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
