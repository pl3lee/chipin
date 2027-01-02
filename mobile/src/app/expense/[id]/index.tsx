import { commentForActivity } from "@chipin/core/activity"
import {
  listComments,
  optimisticCommentAuthor,
  optimisticCommentId,
  sendExpenseComment,
} from "@chipin/core/comments"
import { deleteExpenseMutationKey } from "@chipin/core/delete-expense"
import type { CommentBody } from "@chipin/core/generated/model"
import { formatMoney } from "@chipin/core/money"
import { paymentDetails } from "@chipin/core/payment"
import { displayName } from "@chipin/core/person"
import {
  type InfiniteData,
  useIsMutating,
  useQueryClient,
} from "@tanstack/react-query"
import {
  type NativeStackNavigationProp,
  useLocalSearchParams,
  useNavigation,
  useRouter,
} from "expo-router"
import {
  type ComponentRef,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import {
  AccessibilityInfo,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  View,
} from "react-native"
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context"
import { Divider } from "@/components/divider"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import {
  ClaimForSheet,
  ClaimLines,
  ClaimShareFooter,
} from "@/components/expense-detail/claim-lines"
import {
  commentsFor,
  commentsQueryFn,
  updateCachedComments,
} from "@/components/expense-detail/comments-cache"
import {
  CommentsHeading,
  CommentsSection,
  CommentsSectionSkeleton,
} from "@/components/expense-detail/comments-section"
import {
  ExpenseSummary,
  ExpenseSummarySkeleton,
} from "@/components/expense-detail/expense-summary"
import {
  HistorySection,
  HistorySectionSkeleton,
} from "@/components/expense-detail/history-section"
import { ItemsSection } from "@/components/expense-detail/items-section"
import {
  PayersSection,
  PayersSectionSkeleton,
} from "@/components/expense-detail/payers-section"
import {
  PaymentNote,
  PaymentParties,
} from "@/components/expense-detail/payment-parties"
import { ReceiptSection } from "@/components/expense-detail/receipt-section"
import { RecurrenceSection } from "@/components/expense-detail/recurrence-section"
import { DetailSection } from "@/components/expense-detail/section"
import {
  SharesSection,
  SharesSectionSkeleton,
} from "@/components/expense-detail/shares-section"
import { ActionSheet } from "@/components/groups/action-sheet"
import { ScreenHeader } from "@/components/header"
import { HeaderAction } from "@/components/header-action"
import {
  keyboardPresentation,
  keyboardViewportPadding,
  useKeyboardHeight,
  useKeyboardVisible,
  useScrollToFocused,
} from "@/components/keyboard"
import { ReportFormSheet } from "@/components/report-form-sheet"
import { ContentColumn } from "@/components/screen"
import { AppText } from "@/components/text"
import { useToast } from "@/components/toast"
import { useBlockPerson } from "@/components/use-block-person"
import type { getV1ActivityResponse } from "@/generated/api/client"
import {
  getGetV1ActivityQueryKey,
  getGetV1ExpensesByExpenseIdCommentsQueryKey,
  postV1ExpensesByExpenseIdRestore,
  useDeleteV1ExpensesByExpenseId,
  useDeleteV1ExpensesByExpenseIdCommentsByCommentId,
  useDeleteV1RecurringByScheduleId,
  useGetV1ExpensesByExpenseId,
  useGetV1ExpensesByExpenseIdComments,
  useGetV1ExpensesByExpenseIdHistory,
  useGetV1GroupsByGroupId,
  useGetV1Me,
  useGetV1Recurring,
  usePostV1ExpensesByExpenseIdComments,
  usePostV1ExpensesByExpenseIdRestore,
} from "@/generated/api/client"
import { cachedCommentActivity } from "@/lib/activity-feed"
import { successData } from "@/lib/api-response"
import { getConversionSession } from "@/lib/conversion-session"
import { describeError } from "@/lib/errors"
import {
  claimablePeople,
  createdViaAgent,
  showsClaimLines,
} from "@/lib/expense-detail"
import { revealScrollDelta } from "@/lib/scroll-offset"
import { stopScheduleMessage } from "@/lib/settings-recurring"
import { useItemClaims } from "@/lib/use-item-claims"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { useTheme } from "@/theme/use-theme"

export default function ExpenseDetailScreen() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const keyboardHeight = useKeyboardHeight()
  const keyboardVisible = useKeyboardVisible()
  const params = useLocalSearchParams<{ activity?: string; id: string }>()
  const expenseId = typeof params.id === "string" ? params.id : ""

  const activityId =
    typeof params.activity === "string" ? params.activity : null
  const composerFocused = useRef(false)
  const layoutRevealSuppressed = useRef(false)
  const scrollContentRef =
    useRef<ReturnType<ComponentRef<typeof ScrollView>["getInnerViewRef"]>>(null)
  const commentsHeadingRef = useRef<ComponentRef<typeof View>>(null)
  const composerRowRef = useRef<ComponentRef<typeof View>>(null)
  const jumpCommentRef = useRef<ComponentRef<typeof View>>(null)
  const jumpedTo = useRef<string | null>(null)
  const composerLayoutY = useRef<number | null>(null)
  const transitionCleanup = useRef<(() => void) | null>(null)
  const [transitionComplete, setTransitionComplete] = useState(false)
  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const expenseQuery = useGetV1ExpensesByExpenseId(expenseId, {
    query: { subscribed },
  })
  const commentsQuery = useGetV1ExpensesByExpenseIdComments(expenseId, {
    query: { queryFn: commentsQueryFn(queryClient, expenseId), subscribed },
  })
  const historyQuery = useGetV1ExpensesByExpenseIdHistory(expenseId, {
    query: { subscribed },
  })
  const recurringQuery = useGetV1Recurring({ query: { subscribed } })

  const me = successData(meQuery.data?.data)
  const meId = me?.id ?? ""
  const expense = successData(expenseQuery.data?.data)
  const loading = !expense && (expenseQuery.isLoading || meQuery.isLoading)
  const claimFooterExpense =
    !loading && expense !== null && showsClaimLines(expense) ? expense : null
  const hasClaimFooter = claimFooterExpense !== null
  const keyboardMode = keyboardPresentation(Platform.OS, hasClaimFooter)
  const nativeKeyboardInsets = keyboardMode === "native-scroll"
  const animatedColumnInset = keyboardMode === "animated-column"
  const { releaseOnBlur, remember, revealOnFocus, scrollRef } =
    useScrollToFocused(keyboardHeight, nativeKeyboardInsets)

  const addComment = usePostV1ExpensesByExpenseIdComments()
  const removeComment = useDeleteV1ExpensesByExpenseIdCommentsByCommentId()
  const navigation =
    useNavigation<
      NativeStackNavigationProp<{ "expense/[id]/index": { id: string } }>
    >()

  const bindTransition = useCallback(
    (node: ComponentRef<typeof View> | null) => {
      transitionCleanup.current?.()
      transitionCleanup.current = null
      if (node === null || !activityId) {
        return
      }
      const complete = () => setTransitionComplete(true)
      const unsubscribe = navigation.addListener("transitionEnd", (event) => {
        if (!event.data.closing) {
          complete()
        }
      })
      // An initial route can mount without a native push transition.
      const timer = setTimeout(complete, 500)
      transitionCleanup.current = () => {
        unsubscribe()
        clearTimeout(timer)
      }
    },
    [activityId, navigation]
  )

  const jumpToComment = useCallback(
    (onRevealed?: () => void) => {
      const scroll = scrollRef.current
      const content = scrollContentRef.current
      const heading = commentsHeadingRef.current
      const target = jumpCommentRef.current ?? heading
      if (!scroll || !content || !target) {
        return
      }
      const reveal = (node: ComponentRef<typeof View>, onFailure: () => void) =>
        node.measureLayout(
          content,
          (_x, y) => {
            if (composerFocused.current) {
              layoutRevealSuppressed.current = true
            }
            scroll.scrollTo({ animated: false, y: Math.max(0, y - 12) })
            onRevealed?.()
            requestAnimationFrame(() => {
              if (
                node === commentsHeadingRef.current ||
                node === jumpCommentRef.current
              ) {
                AccessibilityInfo.sendAccessibilityEvent(node, "focus")
              }
            })
          },
          onFailure
        )

      reveal(target, () => {
        if (heading && heading !== target) {
          reveal(heading, () => undefined)
        }
      })
    },
    [scrollRef]
  )
  const revealComposerIfClipped = () => {
    const scrollView = scrollRef.current
    if (!scrollView) {
      return
    }
    const scroll = scrollView.getNativeScrollRef()
    const composer = composerRowRef.current
    if (!scroll || !composer) {
      return
    }
    const viewport = scroll.getBoundingClientRect()
    const row = composer.getBoundingClientRect()
    const delta = revealScrollDelta({
      composerTop: row.top,
      composerBottom: row.bottom,
      viewportTop: viewport.top,
      viewportBottom: viewport.bottom,
      keyboardOverlap: nativeKeyboardInsets ? keyboardHeight : 0,
    })
    if (delta === null) {
      return
    }
    scrollView.scrollTo({
      animated: true,
      y: Math.max(0, scroll.scrollTop + delta),
    })
  }
  const removeExpense = useDeleteV1ExpensesByExpenseId({
    mutation: { mutationKey: deleteExpenseMutationKey(expenseId) },
  })
  const deletePending =
    useIsMutating({ mutationKey: deleteExpenseMutationKey(expenseId) }) > 0
  const restoreExpense = usePostV1ExpensesByExpenseIdRestore()
  const stopRecurring = useDeleteV1RecurringByScheduleId()
  const toast = useToast()
  const claims = useItemClaims(expenseId, meId)
  const [menuOpen, setMenuOpen] = useState(false)
  const [commentMenu, setCommentMenu] = useState<CommentBody | null>(null)
  const [reportTarget, setReportTarget] = useState<{
    kind: "comment" | "expense"
    id: string
    name?: string
  } | null>(null)
  const { confirmBlock } = useBlockPerson()
  const [claimSheetItemId, setClaimSheetItemId] = useState<string | null>(null)
  const [claimSheetSession, setClaimSheetSession] = useState(0)

  const payment = expense ? paymentDetails(expense, meId) : null
  const commentListBody = successData(commentsQuery.data?.data)
  const commentsReady = commentListBody !== null
  const authorReady = me !== null && meId !== ""
  const canSendComments = commentsReady && authorReady
  const comments = listComments(commentListBody)
  const serverComments = comments
  const cachePages = activityId
    ? queryClient
        .getQueriesData<InfiniteData<getV1ActivityResponse>>({
          queryKey: getGetV1ActivityQueryKey(),
        })
        .flatMap(([, feed]) =>
          Array.isArray(feed?.pages)
            ? [{ pages: feed.pages.filter((page) => page.status === 200) }]
            : []
        )
    : []
  const commentEvent = activityId
    ? cachedCommentActivity(cachePages, activityId, expenseId)
    : undefined
  const jumpCommentId = commentEvent
    ? commentForActivity(commentEvent, expenseId, serverComments)
    : null
  const jumpTarget =
    expense && activityId && !commentsQuery.isFetching
      ? `${expense.id}:${activityId}`
      : null

  useLayoutEffect(() => {
    if (
      !transitionComplete ||
      !subscribed ||
      !jumpTarget ||
      jumpedTo.current === jumpTarget
    ) {
      return
    }
    const frame = requestAnimationFrame(() => {
      if (jumpedTo.current === jumpTarget) {
        return
      }
      jumpToComment(() => {
        jumpedTo.current = jumpTarget
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [jumpTarget, jumpToComment, subscribed, transitionComplete])
  const activities = successData(historyQuery.data?.data)?.activities ?? []
  const schedule = (
    successData(recurringQuery.data?.data)?.schedules ?? []
  ).find((candidate) => candidate.id === expense?.recurring_schedule_id)
  const error = expenseQuery.error ?? meQuery.error

  const groupId = expense?.group_id ?? ""
  const groupQuery = useGetV1GroupsByGroupId(groupId, {
    query: {
      enabled: claimSheetItemId !== null && groupId !== "",
      subscribed,
    },
  })
  const members = (successData(groupQuery.data?.data)?.members ?? []).filter(
    (member) => !member.is_deleted
  )
  const claimPeople = expense ? claimablePeople(expense) : []
  const claimSheetItem =
    (expense?.items ?? []).find((item) => item.id === claimSheetItemId) ?? null

  const refresh = usePullToRefresh([
    expenseQuery.refetch,
    commentsQuery.refetch,
    historyQuery.refetch,
    recurringQuery.refetch,
    meQuery.refetch,
  ])

  const goBack = () => {
    if (router.canGoBack()) {
      router.back()
    } else {
      router.replace("/(tabs)")
    }
  }

  const restore = async (id: string) => {
    try {
      await restoreExpense.mutateAsync({ expenseId: id })
      await queryClient.invalidateQueries()
    } catch (caught) {
      toast.show({ message: describeError(caught) })
    }
  }

  const restoreAfterDelete = async (id: string) => {
    try {
      await postV1ExpensesByExpenseIdRestore(id)
      await queryClient.invalidateQueries()
    } catch (caught) {
      toast.show({ message: describeError(caught) })
    }
  }

  const remove = async (id: string) => {
    if (deletePending) {
      return
    }
    try {
      await removeExpense.mutateAsync({ expenseId: id })
      if (navigation.isFocused()) {
        goBack()
      }
      void queryClient.invalidateQueries()
      toast.show({
        actions: [
          {
            icon: "arrow-undo",
            label: "Undo",
            onPress: () => void restoreAfterDelete(id),
          },
        ],
        message: "Expense deleted",
      })
    } catch (caught) {
      toast.show({ message: describeError(caught) })
    }
  }

  const confirmDelete = (id: string) => {
    if (deletePending) {
      return
    }
    Alert.alert(
      "Delete this expense?",
      "Balances update for everyone who shares it.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => void remove(id),
        },
      ],
      { cancelable: true }
    )
  }

  const stop = async (scheduleId: string) => {
    try {
      await stopRecurring.mutateAsync({ scheduleId })
      await queryClient.invalidateQueries()
    } catch (caught) {
      toast.show({ message: describeError(caught) })
    }
  }

  const confirmStop = () => {
    const scheduleId = expense?.recurring_schedule_id
    if (!expense || !scheduleId) {
      return
    }
    const template = schedule?.template ?? expense
    Alert.alert(
      "Stop repeating?",
      stopScheduleMessage(
        template.description,
        formatMoney(template.total_minor, template.currency),
        schedule?.next_date ?? null
      ),
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Stop",
          style: "destructive",
          onPress: () => void stop(scheduleId),
        },
      ],
      { cancelable: true }
    )
  }

  const commentSequence = useRef(0)
  const submitComment = async (body: string) => {
    if (!expense || !canSendComments || me === null) {
      return
    }
    const commentsKey = getGetV1ExpensesByExpenseIdCommentsQueryKey(expense.id)
    const owner = getConversionSession()
    const isCurrent = () => getConversionSession() === owner
    try {
      await sendExpenseComment({
        author: optimisticCommentAuthor(me),
        body,
        canSend: () => isCurrent() && canSendComments,
        cancelReads: () => queryClient.cancelQueries({ queryKey: commentsKey }),
        comments: commentsFor(queryClient),
        createdAt: new Date().toISOString(),
        expenseId: expense.id,
        id: optimisticCommentId(commentSequence.current++),
        isCurrent,
        post: async (draft) => {
          const response = await addComment.mutateAsync({
            data: { body: draft },
            expenseId: expense.id,
          })
          return successData(response.data)
        },
        refresh: () => {
          if (!isCurrent()) {
            return undefined
          }
          return queryClient.invalidateQueries()
        },
        updateComments: (update) => {
          if (!isCurrent()) {
            return
          }
          updateCachedComments(queryClient, expense.id, update)
        },
      })
    } catch (caught) {
      if (!isCurrent()) {
        return
      }
      toast.show({ message: describeError(caught) })
      throw caught
    }
  }

  const confirmDeleteComment = (comment: CommentBody) => {
    if (!expense) {
      return
    }

    Alert.alert(
      "Delete this comment?",
      undefined,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            const owner = getConversionSession()
            const isCurrent = () => getConversionSession() === owner
            void (async () => {
              try {
                await removeComment.mutateAsync({
                  commentId: comment.id,
                  expenseId: expense.id,
                })
                if (!isCurrent()) {
                  return
                }
                await queryClient.invalidateQueries()
              } catch (caught) {
                if (isCurrent()) {
                  toast.show({ message: describeError(caught) })
                }
              }
            })()
          },
        },
      ],
      { cancelable: true }
    )
  }

  const column = (
    <ContentColumn
      style={{
        flex: 1,
        paddingBottom: keyboardViewportPadding(Platform.OS, keyboardHeight),
      }}
    >
      <View
        ref={bindTransition}
        style={{ paddingHorizontal: 20, paddingTop: 8 }}
      >
        <ScreenHeader
          onBack={goBack}
          right={
            expense && (expense.deleted_at !== null || !deletePending) ? (
              <View style={{ flexDirection: "row" }}>
                {activityId ? (
                  <HeaderAction
                    accessibilityLabel={
                      jumpCommentId ? "Jump to comment" : "Jump to Comments"
                    }
                    disabled={commentsQuery.isLoading}
                    name="chatbubble-outline"
                    onPress={() => jumpToComment()}
                  />
                ) : null}
                <HeaderAction
                  accessibilityLabel="More actions"
                  name="ellipsis-horizontal"
                  onPress={() => setMenuOpen(true)}
                />
              </View>
            ) : undefined
          }
        />
      </View>

      <ScrollView
        automaticallyAdjustKeyboardInsets={nativeKeyboardInsets}
        contentContainerStyle={{
          gap: 24,
          // Clears the claim footer, so the last split row scrolls into view.
          paddingBottom: 40,
          paddingHorizontal: 20,
          paddingTop: 2,
        }}
        innerViewRef={scrollContentRef}
        key={refresh.scrollKey}
        keyboardShouldPersistTaps="handled"
        onMomentumScrollEnd={() => {
          if (composerFocused.current && !layoutRevealSuppressed.current) {
            revealComposerIfClipped()
          }
        }}
        onScrollBeginDrag={() => {
          if (composerFocused.current) {
            layoutRevealSuppressed.current = true
          }
        }}
        ref={scrollRef}
        refreshControl={refresh.control}
      >
        {loading ? (
          <>
            <ExpenseSummarySkeleton />
            <PayersSectionSkeleton />
            <SharesSectionSkeleton rows={2} />
            <Divider />
            <CommentsSectionSkeleton />
          </>
        ) : null}

        {!loading && !expense && error ? (
          <ErrorNotice message={describeError(error)} onRetry={refresh.retry} />
        ) : null}

        {!loading && !expense && !error ? (
          <EmptyState
            actionLabel="Go back"
            body="It may have been removed, or you no longer have access."
            onAction={goBack}
            title="Expense not found"
          />
        ) : null}

        {expense ? (
          <>
            <ExpenseSummary
              expense={expense}
              meId={meId}
              onRestore={() => void restore(expense.id)}
              payment={payment}
              restoring={restoreExpense.isPending}
              viaAgent={createdViaAgent(activities)}
            />
            {payment ? (
              <PaymentParties meId={meId} payment={payment} />
            ) : (
              <>
                <PayersSection expense={expense} meId={meId} />
                {showsClaimLines(expense) ? (
                  <ClaimLines
                    claims={claims}
                    expense={expense}
                    hideError={claimSheetItem !== null}
                    meId={meId}
                    onClaimFor={(item) => {
                      claims.clearError()
                      setClaimSheetSession((session) => session + 1)
                      setClaimSheetItemId(item.id)
                    }}
                    people={claimPeople}
                  />
                ) : null}
                <SharesSection expense={expense} meId={meId} />
                {expense.split_method === "itemized" &&
                !showsClaimLines(expense) ? (
                  <ItemsSection expense={expense} meId={meId} />
                ) : null}
              </>
            )}
            {expense.notes.trim() !== "" ? (
              payment ? (
                <PaymentNote note={expense.notes} />
              ) : (
                <DetailSection title="Notes">
                  <AppText variant="small">{expense.notes}</AppText>
                </DetailSection>
              )
            ) : null}
            {expense.receipt_url ? <ReceiptSection expense={expense} /> : null}
            {expense.repeat !== "none" ? (
              <RecurrenceSection
                expense={expense}
                nextDate={schedule?.next_date ?? null}
                onStop={confirmStop}
                stopping={stopRecurring.isPending}
              />
            ) : null}

            <Divider />

            {commentsQuery.isLoading ? (
              <CommentsSectionSkeleton />
            ) : !commentsReady ? (
              <View style={{ gap: 10 }}>
                <CommentsHeading headingRef={commentsHeadingRef} />
                <ErrorNotice
                  message={
                    commentsQuery.error
                      ? describeError(commentsQuery.error)
                      : "Comments could not load."
                  }
                  onRetry={() => void commentsQuery.refetch()}
                />
              </View>
            ) : (
              <View onLayout={remember("comments")}>
                {!authorReady && meQuery.error ? (
                  <ErrorNotice
                    message={describeError(meQuery.error)}
                    onRetry={() => void meQuery.refetch()}
                  />
                ) : null}
                <CommentsSection
                  canSend={canSendComments}
                  comments={comments}
                  composerRef={composerRowRef}
                  headingRef={commentsHeadingRef}
                  jumpCommentId={jumpCommentId}
                  jumpRef={jumpCommentRef}
                  meId={meId}
                  onAdd={submitComment}
                  onComposerBlur={() => {
                    composerFocused.current = false
                    layoutRevealSuppressed.current = false
                    releaseOnBlur("composer")()
                  }}
                  onComposerFocus={() => {
                    const alreadyFocused = composerFocused.current
                    composerFocused.current = true
                    if (alreadyFocused) {
                      revealComposerIfClipped()
                      if (keyboardVisible) {
                        return
                      }
                    }
                    if (!nativeKeyboardInsets) {
                      revealOnFocus("composer")()
                    }
                  }}
                  onComposerLayout={(event) => {
                    remember("composer", "comments")(event)
                    const y = event.nativeEvent.layout.y
                    const moved = composerLayoutY.current !== y
                    composerLayoutY.current = y
                    if (
                      composerFocused.current &&
                      !layoutRevealSuppressed.current &&
                      moved
                    ) {
                      if (keyboardVisible) {
                        revealComposerIfClipped()
                      } else {
                        revealOnFocus("composer")()
                      }
                    }
                  }}
                  onComposerTextChange={() => {
                    if (!composerFocused.current) {
                      return
                    }
                    layoutRevealSuppressed.current = false
                    revealComposerIfClipped()
                  }}
                  onDelete={confirmDeleteComment}
                  onLongPressComment={setCommentMenu}
                  readOnly={expense.deleted_at !== null}
                />
              </View>
            )}
          </>
        ) : null}

        {expense || loading ? (
          historyQuery.isLoading ||
          expenseQuery.isLoading ||
          meQuery.isLoading ? (
            <HistorySectionSkeleton />
          ) : (
            <HistorySection activities={activities} meId={meId} />
          )
        ) : null}
      </ScrollView>

      {claimFooterExpense !== null ? (
        <View
          style={{
            borderTopColor: colors.border,
            borderTopWidth: 1,
            paddingBottom: keyboardHeight > 0 ? 12 : insets.bottom,
            paddingHorizontal: 20,
            paddingTop: 12,
          }}
        >
          <ClaimShareFooter
            expense={claimFooterExpense}
            meId={meId}
            saved={claims.saved}
          />
        </View>
      ) : null}

      {expense ? (
        <ActionSheet
          actions={
            expense.deleted_at !== null
              ? [
                  {
                    label: "Report",
                    onPress: () =>
                      setReportTarget({ kind: "expense", id: expense.id }),
                  },
                ]
              : [
                  {
                    label: "Edit",
                    onPress: () => {
                      if (expense.kind === "payment") {
                        router.push(
                          `/settle-up?paymentId=${encodeURIComponent(expense.id)}`
                        )
                        return
                      }
                      router.push(`/expense/${expense.id}/edit`)
                    },
                  },
                  ...(expense.kind !== "payment"
                    ? [
                        {
                          label: "Duplicate",
                          onPress: () =>
                            router.push(
                              `/expense/new?duplicateOf=${encodeURIComponent(expense.id)}`
                            ),
                        },
                      ]
                    : []),
                  {
                    destructive: true,
                    label: "Delete",
                    onPress: () => confirmDelete(expense.id),
                  },
                  {
                    label: "Report",
                    onPress: () =>
                      setReportTarget({ kind: "expense", id: expense.id }),
                  },
                ]
          }
          onClose={() => setMenuOpen(false)}
          visible={menuOpen}
        />
      ) : null}

      <ActionSheet
        actions={
          commentMenu
            ? [
                {
                  label: "Report comment",
                  onPress: () =>
                    setReportTarget({
                      kind: "comment",
                      id: commentMenu.id,
                      name: displayName(commentMenu.author, meId),
                    }),
                },
                ...(!commentMenu.author.is_deleted
                  ? [
                      {
                        label: `Block ${displayName(commentMenu.author, meId)}`,
                        onPress: () =>
                          confirmBlock(
                            commentMenu.author.id,
                            displayName(commentMenu.author, meId)
                          ),
                      },
                    ]
                  : []),
              ]
            : []
        }
        onClose={() => setCommentMenu(null)}
        visible={commentMenu !== null}
      />

      {reportTarget ? (
        <ReportFormSheet
          displayName={reportTarget.name}
          kind={reportTarget.kind}
          onClose={() => setReportTarget(null)}
          targetId={reportTarget.id}
          visible={reportTarget !== null}
        />
      ) : null}

      <ClaimForSheet
        error={
          claims.error && claims.error.itemId === claimSheetItemId
            ? claims.error.message
            : undefined
        }
        item={claimSheetItem}
        key={`claimfor-${claimSheetSession}`}
        loading={groupQuery.isLoading}
        meId={meId}
        onClose={() => setClaimSheetItemId(null)}
        onSetClaim={(personId, claim) => {
          if (claimSheetItem) {
            void claims.change(claimSheetItem, { claim, personId })
          }
        }}
        onSplitAmongEveryone={() => {
          if (claimSheetItem) {
            void claims.change(claimSheetItem, { everyone: true })
          }
        }}
        people={members.map((member) => ({
          id: member.id,
          isPlaceholder: member.is_placeholder,
          name: member.name,
        }))}
        pending={
          claims.declining ||
          (claimSheetItemId !== null &&
            claims.pendingItemIds.includes(claimSheetItemId))
        }
      />
    </ContentColumn>
  )

  return (
    <SafeAreaView
      edges={["top", "left", "right"]}
      style={{ backgroundColor: colors.page, flex: 1 }}
    >
      {Platform.OS === "ios" ? (
        <KeyboardAvoidingView
          behavior="padding"
          enabled={animatedColumnInset}
          style={{ flex: 1 }}
        >
          {column}
        </KeyboardAvoidingView>
      ) : (
        column
      )}
    </SafeAreaView>
  )
}
