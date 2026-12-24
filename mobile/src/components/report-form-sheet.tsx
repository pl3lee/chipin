import type {
  CreateReportRequestBodyKind,
  CreateReportRequestBodyReason,
} from "@chipin/core/generated/model"
import { CreateReportRequestBodyReason as Reason } from "@chipin/core/generated/model"
import { Ionicons } from "@expo/vector-icons"
import { useRef, useState } from "react"
import {
  Alert,
  Keyboard,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { BottomSheetModal } from "@/components/bottom-sheet-modal"
import { Button } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { AppText } from "@/components/text"
import { useToast } from "@/components/toast"
import { usePostV1Reports } from "@/generated/api/client"
import { describeError } from "@/lib/errors"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const reasons: readonly {
  value: CreateReportRequestBodyReason
  label: string
}[] = [
  { value: Reason.spam, label: "Spam" },
  { value: Reason.harassment, label: "Harassment or bullying" },
  { value: Reason.hate, label: "Hate speech" },
  { value: Reason.sexual, label: "Sexual content" },
  { value: Reason.violence, label: "Violence or threats" },
  { value: Reason.other, label: "Something else" },
]

export function ReportFormSheet({
  displayName,
  kind,
  onClose,
  targetId,
  visible,
}: {
  displayName?: string
  kind: CreateReportRequestBodyKind
  onClose: () => void
  targetId: string
  visible: boolean
}) {
  const { colors } = useTheme()
  const toast = useToast()
  const report = usePostV1Reports()
  const [reason, setReason] = useState<CreateReportRequestBodyReason | null>(
    null
  )
  const [details, setDetails] = useState("")
  const [error, setError] = useState<string | null>(null)
  const sending = useRef(false)
  const titles = {
    comment: "Report comment",
    expense: "Report expense",
    person: `Report ${displayName ?? "person"}`,
    group: "Report group",
  } satisfies Record<CreateReportRequestBodyKind, string>

  const close = () => {
    setReason(null)
    setDetails("")
    setError(null)
    onClose()
  }

  const requestClose = () => {
    if (sending.current) return
    if (reason === null && details.length === 0) {
      close()
      return
    }
    Keyboard.dismiss()
    Alert.alert(
      "Discard this report?",
      "Your selected reason and any details will be lost.",
      [
        { style: "cancel", text: "Keep editing" },
        { onPress: close, style: "destructive", text: "Discard" },
      ],
      { cancelable: true }
    )
  }

  const submit = async () => {
    if (!reason || sending.current) return
    sending.current = true
    setError(null)
    try {
      await report.mutateAsync({
        data: {
          kind,
          target_id: targetId,
          reason,
          ...(details.trim() ? { details } : {}),
        },
      })
      close()
      toast.show({
        check: true,
        message: "Report sent. Thanks for telling us.",
      })
    } catch (caught) {
      setError(describeError(caught))
    } finally {
      sending.current = false
    }
  }

  return (
    <BottomSheetModal onClose={requestClose} visible={visible}>
      <SafeAreaView
        edges={["bottom", "left", "right"]}
        style={{
          alignSelf: "center",
          backgroundColor: colors.page,
          maxHeight: "90%",
          maxWidth: 560,
          width: "100%",
        }}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 12, padding: 20 }}
        >
          <AppText variant="title">{titles[kind]}</AppText>
          <AppText variant="body">Why are you reporting this?</AppText>
          <View
            style={{
              backgroundColor: colors.border,
              borderRadius: radii.card,
              gap: 1,
              overflow: "hidden",
            }}
          >
            {reasons.map((item) => {
              const selected = reason === item.value
              return (
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  key={item.value}
                  onPress={() => setReason(item.value)}
                  style={{
                    alignItems: "center",
                    backgroundColor: colors.card,
                    flexDirection: "row",
                    gap: 10,
                    minHeight: 48,
                    justifyContent: "space-between",
                    paddingHorizontal: 14,
                  }}
                >
                  <AppText variant="body">{item.label}</AppText>
                  {selected ? (
                    <Ionicons
                      color={colors.accent}
                      name="checkmark-circle"
                      size={20}
                    />
                  ) : null}
                </Pressable>
              )
            })}
          </View>
          <AppText variant="body">Anything else we should know?</AppText>
          <TextInput
            accessibilityLabel="Anything else we should know?"
            maxLength={1000}
            multiline
            onChangeText={setDetails}
            placeholder="Optional"
            placeholderTextColor={colors.muted}
            style={{
              backgroundColor: colors.card,
              borderColor: colors.fieldBorder,
              borderRadius: radii.control,
              borderWidth: 1,
              color: colors.ink,
              minHeight: 88,
              padding: 12,
              textAlignVertical: "top",
            }}
            value={details}
          />
          <AppText tone="muted" variant="small">
            The people who run this ChipIn server read every report.{" "}
            {displayName
              ? `${displayName} won't know you reported this.`
              : "Nobody is told who reported it."}
          </AppText>
          {error ? <ErrorNotice message={error} /> : null}
          <Button
            disabled={report.isPending}
            label="Cancel"
            onPress={requestClose}
            variant="secondary"
          />
          <Button
            disabled={!reason || report.isPending}
            label="Send report"
            onPress={() => void submit()}
          />
        </ScrollView>
      </SafeAreaView>
    </BottomSheetModal>
  )
}
