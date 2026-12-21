import {
  commentDraftAfterFailure,
  isOptimisticComment,
} from "@chipin/core/comments"
import type { CommentBody } from "@chipin/core/generated/model"
import { displayName } from "@chipin/core/person"
import { Ionicons } from "@expo/vector-icons"
import { Image } from "expo-image"
import { type ComponentRef, type Ref, useRef, useState } from "react"
import type { LayoutChangeEvent, ViewStyle } from "react-native"
import { ActivityIndicator, Pressable, TextInput, View } from "react-native"
import { Avatar } from "@/components/avatar"
import {
  SkeletonBlock,
  SkeletonCircle,
  SkeletonText,
} from "@/components/skeleton"
import { AppText } from "@/components/text"
import { useAvatarSource } from "@/lib/avatar-source"
import { formatDetailTime } from "@/lib/expense-detail"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { DetailSectionSkeleton } from "./section"

const COMMENT_ROW: ViewStyle = { flexDirection: "row", gap: 10 }
const COMMENT_AVATAR_SIZE = 30
const COMPOSER_ROW: ViewStyle = {
  alignItems: "center",
  flexDirection: "row",
  gap: 8,
}
const COMPOSER_HEIGHT = 46

function CommentAvatar({
  author,
  size,
}: {
  author: CommentBody["author"]
  size: number
}) {
  const source = useAvatarSource(author.avatar_url)
  const [failedUri, setFailedUri] = useState<string | null>(null)
  const uri = source?.uri ?? null

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={{
        borderRadius: size / 2,
        height: size,
        overflow: "hidden",
        width: size,
      }}
    >
      <Avatar
        id={author.id}
        isPlaceholder={author.is_placeholder}
        name={author.name}
        size={size}
      />
      {source && failedUri !== uri ? (
        <Image
          contentFit="cover"
          onError={() => setFailedUri(uri)}
          source={source}
          style={{ bottom: 0, left: 0, position: "absolute", right: 0, top: 0 }}
        />
      ) : null}
    </View>
  )
}

export function CommentsHeading({
  headingRef,
  title = "Comments",
}: {
  headingRef: Ref<ComponentRef<typeof View>>
  title?: string
}) {
  return (
    <View
      accessibilityRole="header"
      accessible
      collapsable={false}
      ref={headingRef}
    >
      <AppText tone="muted" variant="small">
        {title}
      </AppText>
    </View>
  )
}

export function CommentsSection({
  canSend,
  comments,
  composerRef,
  headingRef,
  jumpCommentId,
  jumpRef,
  meId,
  onAdd,
  onComposerBlur,
  onComposerFocus,
  onComposerLayout,
  onComposerTextChange,
  onDelete,
  onLongPressComment,
  readOnly = false,
}: {
  canSend: boolean
  comments: readonly CommentBody[]
  composerRef: Ref<ComponentRef<typeof View>>
  headingRef: Ref<ComponentRef<typeof View>>
  jumpCommentId: string | null
  jumpRef: Ref<ComponentRef<typeof View>>
  meId: string
  onAdd: (body: string) => Promise<void>
  onComposerBlur: () => void
  onComposerFocus: () => void
  onComposerLayout: (event: LayoutChangeEvent) => void
  onComposerTextChange: () => void
  onDelete: (comment: CommentBody) => void
  onLongPressComment: (comment: CommentBody) => void
  readOnly?: boolean
}) {
  const { colors } = useTheme()
  const [draft, setDraft] = useState("")
  const [sending, setSending] = useState(false)
  const sendInFlight = useRef(false)
  const canSubmit = canSend && draft.trim() !== "" && !sending

  const submit = async () => {
    if (!canSend) {
      return
    }
    const body = draft.trim()
    if (body === "" || sendInFlight.current) {
      return
    }

    sendInFlight.current = true
    setSending(true)
    setDraft("")
    try {
      await onAdd(body)
    } catch {
      setDraft((current) => commentDraftAfterFailure(current, body))
    } finally {
      sendInFlight.current = false
      setSending(false)
    }
  }

  const title = comments.length > 0 ? `Comments ${comments.length}` : "Comments"

  return (
    <View style={{ gap: 10 }}>
      <CommentsHeading headingRef={headingRef} title={title} />
      {comments.length > 0 ? (
        <View style={{ gap: 14 }}>
          {comments.map((comment) => {
            const highlighted = comment.id === jumpCommentId
            const rowStyle = [
              COMMENT_ROW,
              highlighted
                ? {
                    backgroundColor: colors.cardAlt,
                    borderRadius: radii.control,
                  }
                : null,
            ]
            const spoken = `${displayName(comment.author, meId)}, ${formatDetailTime(comment.created_at)}, ${comment.body}`
            const row = (
              <>
                <CommentAvatar
                  author={comment.author}
                  size={COMMENT_AVATAR_SIZE}
                />
                <View
                  accessibilityLabel={
                    highlighted && comment.author.id === meId
                      ? spoken
                      : undefined
                  }
                  accessible={highlighted && comment.author.id === meId}
                  ref={
                    highlighted && comment.author.id === meId
                      ? jumpRef
                      : undefined
                  }
                  style={{ flex: 1, gap: 2 }}
                  testID={
                    highlighted && comment.author.id === meId
                      ? "activity-comment-target"
                      : undefined
                  }
                >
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
                {comment.author.id === meId && !isOptimisticComment(comment) ? (
                  <Pressable
                    accessible
                    accessibilityLabel="Delete comment"
                    accessibilityRole="button"
                    hitSlop={8}
                    onPress={() => onDelete(comment)}
                    style={({ pressed }) => ({
                      alignItems: "center",
                      height: 44,
                      justifyContent: "center",
                      opacity: pressed ? 0.6 : 1,
                      width: 44,
                    })}
                  >
                    <Ionicons
                      color={colors.muted}
                      name="trash-outline"
                      size={18}
                    />
                  </Pressable>
                ) : null}
              </>
            )
            const rowKey = comment.id
            if (comment.author.id === meId) {
              return (
                <View key={rowKey} style={rowStyle}>
                  {row}
                </View>
              )
            }
            const actionLabel = comment.author.is_deleted
              ? "Report comment"
              : "Report comment or block author"
            const accessibilityHint = comment.author.is_deleted
              ? "Long press to report this comment."
              : "Long press to report this comment or block its author."
            return (
              <Pressable
                accessibilityActions={[
                  { name: "longpress", label: actionLabel },
                ]}
                accessibilityHint={accessibilityHint}
                accessibilityLabel={highlighted ? spoken : undefined}
                accessibilityRole="button"
                delayLongPress={350}
                key={rowKey}
                onAccessibilityAction={(event) => {
                  if (event.nativeEvent.actionName === "longpress") {
                    onLongPressComment(comment)
                  }
                }}
                onLongPress={() => onLongPressComment(comment)}
                ref={highlighted ? jumpRef : undefined}
                style={rowStyle}
                testID={highlighted ? "activity-comment-target" : undefined}
              >
                {row}
              </Pressable>
            )
          })}
        </View>
      ) : null}

      {readOnly ? null : (
        <View
          onLayout={onComposerLayout}
          ref={composerRef}
          style={COMPOSER_ROW}
        >
          <TextInput
            accessibilityLabel="Add a comment"
            autoCapitalize="sentences"
            editable={canSend}
            onBlur={onComposerBlur}
            onChangeText={(text) => {
              setDraft(text)
              onComposerTextChange()
            }}
            onFocus={onComposerFocus}
            onPressIn={onComposerFocus}
            onSubmitEditing={() => void submit()}
            placeholder="Add a comment"
            placeholderTextColor={colors.muted}
            returnKeyType="send"
            submitBehavior="submit"
            selectionColor={colors.accent}
            style={{
              backgroundColor: colors.card,
              borderColor: colors.fieldBorder,
              borderRadius: radii.control,
              borderWidth: 1,
              color: colors.ink,
              flex: 1,
              fontFamily: "Geist_400Regular",
              fontSize: 16,
              minHeight: COMPOSER_HEIGHT,
              paddingHorizontal: 12,
              paddingVertical: 10,
            }}
            value={draft}
          />
          <Pressable
            accessible
            accessibilityLabel="Send comment"
            accessibilityRole="button"
            accessibilityState={{ disabled: !canSubmit }}
            disabled={!canSubmit}
            onPress={() => void submit()}
            style={{
              alignItems: "center",
              backgroundColor: colors.accent,
              borderRadius: radii.control,
              height: COMPOSER_HEIGHT,
              justifyContent: "center",
              opacity: canSubmit ? 1 : 0.5,
              width: COMPOSER_HEIGHT,
            }}
          >
            {sending ? (
              <ActivityIndicator color={colors.onAccent} size="small" />
            ) : (
              <Ionicons color={colors.onAccent} name="send" size={18} />
            )}
          </Pressable>
        </View>
      )}
    </View>
  )
}

export function CommentsSectionSkeleton() {
  return (
    <DetailSectionSkeleton>
      <View style={COMMENT_ROW}>
        <SkeletonCircle size={COMMENT_AVATAR_SIZE} />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: "row", gap: 6 }}>
            <SkeletonText variant="small" width={70} />
            <SkeletonText variant="caption" width={48} />
          </View>
          <SkeletonText variant="small" width="80%" />
        </View>
      </View>

      <View style={COMPOSER_ROW}>
        <View style={{ flex: 1 }}>
          <SkeletonBlock
            height={COMPOSER_HEIGHT}
            radius={radii.control}
            width="100%"
          />
        </View>
        <SkeletonBlock
          height={COMPOSER_HEIGHT}
          radius={radii.control}
          width={COMPOSER_HEIGHT}
        />
      </View>
    </DetailSectionSkeleton>
  )
}
