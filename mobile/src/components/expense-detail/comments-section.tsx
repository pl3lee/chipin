import { Ionicons } from "@expo/vector-icons"
import { useState } from "react"
import { ActivityIndicator, Pressable, TextInput, View } from "react-native"

import { Avatar } from "@/components/avatar"
import { AppText } from "@/components/text"
import type { CommentBody } from "@/generated/api/model"
import { formatDetailTime } from "@/lib/expense-detail"
import { displayName } from "@/lib/person"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { DetailSection } from "./section"

export function CommentsSection({
  comments,
  meId,
  onAdd,
  onDelete,
}: {
  comments: readonly CommentBody[]
  meId: string
  onAdd: (body: string) => Promise<void>
  onDelete: (comment: CommentBody) => void
}) {
  const { colors } = useTheme()
  const [draft, setDraft] = useState("")
  const [sending, setSending] = useState(false)
  const canSend = draft.trim() !== "" && !sending

  const submit = async () => {
    const body = draft.trim()
    if (body === "" || sending) {
      return
    }

    setSending(true)
    const sent = await onAdd(body).then(
      () => true,
      () => false
    )
    if (sent) {
      setDraft("")
    }
    setSending(false)
  }

  return (
    <DetailSection
      detail={comments.length > 0 ? String(comments.length) : undefined}
      title="Comments"
    >
      {comments.length > 0 ? (
        <View style={{ gap: 14 }}>
          {comments.map((comment) => (
            <View key={comment.id} style={{ flexDirection: "row", gap: 10 }}>
              <Avatar
                id={comment.author.id}
                isPlaceholder={comment.author.is_placeholder}
                name={comment.author.name}
                size={30}
              />
              <View style={{ flex: 1, gap: 2 }}>
                <View
                  style={{
                    alignItems: "baseline",
                    flexDirection: "row",
                    flexWrap: "wrap",
                    gap: 6,
                  }}
                >
                  <AppText
                    style={{ fontFamily: "Geist_500Medium" }}
                    variant="small"
                  >
                    {displayName(comment.author, meId)}
                  </AppText>
                  <AppText tone="muted" variant="caption">
                    {formatDetailTime(comment.created_at)}
                  </AppText>
                </View>
                <AppText variant="small">{comment.body}</AppText>
              </View>
              {comment.author.id === meId &&
              !comment.id.startsWith("optimistic-") ? (
                <Pressable
                  accessible
                  accessibilityLabel="Delete comment"
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => onDelete(comment)}
                  style={({ pressed }) => ({
                    alignSelf: "flex-start",
                    opacity: pressed ? 0.6 : 1,
                    padding: 2,
                  })}
                >
                  <Ionicons
                    color={colors.muted}
                    name="trash-outline"
                    size={18}
                  />
                </Pressable>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}

      <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
        <TextInput
          accessibilityLabel="Add a comment"
          autoCapitalize="sentences"
          onChangeText={setDraft}
          onSubmitEditing={() => void submit()}
          placeholder="Add a comment"
          placeholderTextColor={colors.muted}
          returnKeyType="send"
          selectionColor={colors.accent}
          style={{
            backgroundColor: colors.card,
            borderColor: colors.border,
            borderRadius: radii.control,
            borderWidth: 1,
            color: colors.ink,
            flex: 1,
            fontFamily: "Geist_400Regular",
            fontSize: 16,
            minHeight: 46,
            paddingHorizontal: 12,
            paddingVertical: 10,
          }}
          value={draft}
        />
        <Pressable
          accessible
          accessibilityLabel="Send comment"
          accessibilityRole="button"
          accessibilityState={{ disabled: !canSend }}
          disabled={!canSend}
          onPress={() => void submit()}
          style={{
            alignItems: "center",
            backgroundColor: colors.accent,
            borderRadius: radii.control,
            height: 46,
            justifyContent: "center",
            opacity: canSend ? 1 : 0.5,
            width: 46,
          }}
        >
          {sending ? (
            <ActivityIndicator color={colors.onAccent} size="small" />
          ) : (
            <Ionicons color={colors.onAccent} name="send" size={18} />
          )}
        </Pressable>
      </View>
    </DetailSection>
  )
}
