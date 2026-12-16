import {
  clientHost,
  connectionAccessLabel,
  connectionMeta,
} from "@chipin/core/agent-connection"
import type { ConnectionResponseBody } from "@chipin/core/generated/model"
import { useQueryClient } from "@tanstack/react-query"
import { Alert, Pressable, View } from "react-native"
import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { useToast } from "@/components/toast"
import {
  getListV1OauthConnectionsQueryKey,
  useDeleteV1OauthConnectionsConnectionId,
} from "@/generated/api/client"
import { describeError } from "@/lib/errors"

import { SettingsBlock, SettingsGroup, SettingsGroupSkeleton } from "./rows"

function ConnectionsSkeleton() {
  return (
    <SettingsGroupSkeleton title={110}>
      <SettingsBlock gap={6}>
        <View
          style={{ alignItems: "flex-start", flexDirection: "row", gap: 12 }}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <SkeletonText variant="heading" width="55%" />
            <SkeletonText variant="caption" width="40%" />
          </View>
          <View style={{ justifyContent: "center", minHeight: 44 }}>
            <SkeletonText variant="small" width={72} />
          </View>
        </View>
        <SkeletonText variant="small" width="70%" />
        <SkeletonText variant="caption" width="50%" />
      </SettingsBlock>
    </SettingsGroupSkeleton>
  )
}

function ConnectionRow({
  connection,
  disabled,
  onDisconnect,
}: {
  connection: ConnectionResponseBody
  disabled: boolean
  onDisconnect: () => void
}) {
  const host = clientHost(connection.client)

  return (
    <SettingsBlock gap={6}>
      <View style={{ alignItems: "flex-start", flexDirection: "row", gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <AppText numberOfLines={1} variant="heading">
            {connection.client.name}
          </AppText>
          {host === null ? null : (
            <AppText numberOfLines={1} tone="muted" variant="caption">
              {host}
            </AppText>
          )}
        </View>
        <Pressable
          accessibilityLabel={`Disconnect ${connection.client.name}`}
          accessibilityRole="button"
          accessibilityState={{ disabled }}
          disabled={disabled}
          hitSlop={8}
          onPress={onDisconnect}
          style={({ pressed }) => ({
            justifyContent: "center",
            minHeight: 44,
            opacity: pressed || disabled ? 0.6 : 1,
          })}
        >
          <AppText tone="owe" variant="small">
            Disconnect
          </AppText>
        </Pressable>
      </View>
      <AppText tone="muted" variant="small">
        {connectionAccessLabel(connection.scopes)}
      </AppText>
      <AppText tone="muted" variant="caption">
        {connectionMeta(connection.created_at, connection.last_used_at)}
      </AppText>
    </SettingsBlock>
  )
}

export function ConnectionsSection({
  connections,
  error,
  isLoading,
  onRetry,
}: {
  connections: ConnectionResponseBody[]
  error: Error | null
  isLoading: boolean
  onRetry: () => void
}) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const disconnect = useDeleteV1OauthConnectionsConnectionId()

  const remove = async (connection: ConnectionResponseBody) => {
    try {
      await disconnect.mutateAsync({ connectionId: connection.id })
      await queryClient.invalidateQueries({
        queryKey: getListV1OauthConnectionsQueryKey(),
      })
      toast.show({ message: `Disconnected ${connection.client.name}.` })
    } catch (caught) {
      toast.show({ message: describeError(caught) })
    }
  }

  const confirmDisconnect = (connection: ConnectionResponseBody) => {
    Alert.alert(
      `Disconnect ${connection.client.name}?`,
      `${connection.client.name} loses access at once.`,
      [
        { style: "cancel", text: "Cancel" },
        {
          onPress: () => void remove(connection),
          style: "destructive",
          text: "Disconnect",
        },
      ],
      { cancelable: true }
    )
  }

  return (
    <View style={{ gap: 20 }}>
      {isLoading && connections.length === 0 ? <ConnectionsSkeleton /> : null}

      {!isLoading && error === null && connections.length === 0 ? (
        <SettingsGroup title="Connected agents">
          <EmptyState title="No agents connected yet" />
        </SettingsGroup>
      ) : null}

      {connections.length > 0 ? (
        <SettingsGroup title="Connected agents">
          {connections.map((connection) => (
            <ConnectionRow
              connection={connection}
              disabled={disconnect.isPending}
              key={connection.id}
              onDisconnect={() => confirmDisconnect(connection)}
            />
          ))}
        </SettingsGroup>
      ) : null}

      {error ? (
        <ErrorNotice message={describeError(error)} onRetry={onRetry} />
      ) : null}
    </View>
  )
}
