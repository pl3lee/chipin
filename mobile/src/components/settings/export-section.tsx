import { useState } from "react"
import { View } from "react-native"

import { Button } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { SkeletonBlock, SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import type { GroupBody } from "@/generated/api/model"
import { describeError } from "@/lib/errors"
import { radii } from "@/theme/tokens"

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
    <SettingsGroupSkeleton>
      <SettingsBlock>
        <View style={{ gap: 6 }}>
          <SkeletonText variant="small" width={32} />
          <SkeletonBlock height={50} radius={radii.control} width="100%" />
        </View>
        <View style={{ gap: 6 }}>
          <SkeletonBlock height={48} radius={radii.control} width="100%" />
          <SkeletonText variant="caption" width="85%" />
        </View>
      </SettingsBlock>
    </SettingsGroupSkeleton>
  )
}
