import { useQueryClient } from "@tanstack/react-query"
import { Alert, Pressable, View } from "react-native"

import { ErrorNotice } from "@/components/error-notice"
import { SkeletonList } from "@/components/skeleton"
import { AppText } from "@/components/text"
import {
  getListV1OauthConnectionsQueryKey,
  useDeleteV1OauthConnectionsConnectionId,
} from "@/generated/api/client"
import type { ConnectionResponseBody } from "@/generated/api/model"
import {
  clientHost,
  connectionAccessLabel,
  connectionMeta,
} from "@/lib/agent-connections"
import { describeError } from "@/lib/errors"

import { SettingsBlock, SettingsGroup } from "./rows"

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
          {host === "" ? null : (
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
  const disconnect = useDeleteV1OauthConnectionsConnectionId()

  const remove = async (connection: ConnectionResponseBody) => {
    try {
      await disconnect.mutateAsync({ connectionId: connection.id })
      await queryClient.invalidateQueries({
        queryKey: getListV1OauthConnectionsQueryKey(),
      })
    } catch (caught) {
      Alert.alert("Could not disconnect", describeError(caught))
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
      ]
    )
  }

  return (
    <View style={{ gap: 20 }}>
      {isLoading && connections.length === 0 ? <SkeletonList rows={1} /> : null}

      <SettingsGroup title="Connected agents">
        {!isLoading && error === null && connections.length === 0 ? (
          <SettingsBlock>
            <AppText tone="muted" variant="small">
              No agents connected yet.
            </AppText>
          </SettingsBlock>
        ) : null}

        {connections.map((connection) => (
          <ConnectionRow
            connection={connection}
            disabled={disconnect.isPending}
            key={connection.id}
            onDisconnect={() => confirmDisconnect(connection)}
          />
        ))}

        {error ? (
          <SettingsBlock>
            <ErrorNotice message={describeError(error)} onRetry={onRetry} />
          </SettingsBlock>
        ) : null}
      </SettingsGroup>
    </View>
  )
}
