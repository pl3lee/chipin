import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { Alert, Pressable, View } from "react-native"

import { Button } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { AppText } from "@/components/text"
import { TextField } from "@/components/text-field"
import {
  getGetV1AuthApiKeysQueryKey,
  useDeleteV1AuthApiKeysByApiKeyId,
  useGetV1AuthApiKeys,
  usePatchV1AuthApiKeysByApiKeyId,
  usePostV1AuthApiKeys,
} from "@/generated/api/client"
import type { APIKeyResponseBody } from "@/generated/api/model"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { CopyButton } from "./copy-button"
import { SettingsBlock, SettingsGroup } from "./rows"

const formatKeyDate = (value: string | null): string => {
  if (!value) {
    return "never"
  }

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return value
  }

  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date)
}

function ApiKeyRow({
  apiKey,
  disabled,
  onRename,
  onRevoke,
}: {
  apiKey: APIKeyResponseBody
  disabled: boolean
  onRename: () => void
  onRevoke: () => void
}) {
  const { colors } = useTheme()

  return (
    <View
      style={{
        backgroundColor: colors.card,
        gap: 8,
        paddingHorizontal: 14,
        paddingVertical: 12,
      }}
    >
      <View style={{ alignItems: "flex-start", flexDirection: "row", gap: 10 }}>
        <View style={{ flex: 1, gap: 3 }}>
          <AppText numberOfLines={1} variant="heading">
            {apiKey.name}
          </AppText>
          <AppText tone="muted" variant="mono">
            {`${apiKey.prefix}…`}
          </AppText>
        </View>
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: 16,
            minHeight: 44,
          }}
        >
          <Pressable
            accessibilityLabel={`Rename ${apiKey.name}`}
            accessibilityRole="button"
            accessibilityState={{ disabled }}
            disabled={disabled}
            hitSlop={8}
            onPress={onRename}
            style={({ pressed }) => ({
              opacity: pressed || disabled ? 0.6 : 1,
            })}
          >
            <AppText tone="accent" variant="small">
              Rename
            </AppText>
          </Pressable>
          <Pressable
            accessibilityLabel={`Revoke ${apiKey.name}`}
            accessibilityRole="button"
            accessibilityState={{ disabled }}
            disabled={disabled}
            hitSlop={8}
            onPress={onRevoke}
            style={({ pressed }) => ({
              opacity: pressed || disabled ? 0.6 : 1,
            })}
          >
            <AppText tone="owe" variant="small">
              Revoke
            </AppText>
          </Pressable>
        </View>
      </View>
      <AppText tone="muted" variant="caption">
        {`Created ${formatKeyDate(apiKey.created_at)} · Last used ${formatKeyDate(
          apiKey.last_used_at
        )}`}
      </AppText>
    </View>
  )
}

export function ApiKeysSection() {
  const { colors } = useTheme()
  const queryClient = useQueryClient()
  const keysQuery = useGetV1AuthApiKeys()
  const createKey = usePostV1AuthApiKeys()
  const renameKey = usePatchV1AuthApiKeysByApiKeyId()
  const revokeKey = useDeleteV1AuthApiKeysByApiKeyId()

  const [name, setName] = useState("")
  const [secret, setSecret] = useState<{ id: string; value: string } | null>(
    null
  )
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingName, setEditingName] = useState("")
  const [error, setError] = useState<string | null>(null)

  const keys = successData(keysQuery.data?.data)?.api_keys ?? []
  const busy = createKey.isPending || renameKey.isPending || revokeKey.isPending

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: getGetV1AuthApiKeysQueryKey() })

  const create = async () => {
    const trimmed = name.trim()
    if (trimmed === "") {
      setError("Enter a name for the API key.")
      return
    }

    setError(null)
    try {
      const response = await createKey.mutateAsync({ data: { name: trimmed } })
      const created = successData(response.data)
      if (created) {
        setSecret({ id: created.id, value: created.api_key })
        setName("")
      }
      await refresh()
    } catch (caught) {
      setError(describeError(caught))
    }
  }

  const beginRename = (apiKey: APIKeyResponseBody) => {
    setEditingId(apiKey.id)
    setEditingName(apiKey.name)
    setError(null)
  }

  const saveRename = async () => {
    if (!editingId) {
      return
    }
    const trimmed = editingName.trim()
    if (trimmed === "") {
      setError("Enter a name for the API key.")
      return
    }

    setError(null)
    try {
      await renameKey.mutateAsync({
        apiKeyId: editingId,
        data: { name: trimmed },
      })
      setEditingId(null)
      setEditingName("")
      await refresh()
    } catch (caught) {
      setError(describeError(caught))
    }
  }

  const revoke = async (apiKey: APIKeyResponseBody) => {
    setError(null)
    try {
      await revokeKey.mutateAsync({ apiKeyId: apiKey.id })
      setSecret((current) => (current?.id === apiKey.id ? null : current))
      setEditingId((current) => (current === apiKey.id ? null : current))
      await refresh()
    } catch (caught) {
      setError(describeError(caught))
    }
  }

  const confirmRevoke = (apiKey: APIKeyResponseBody) => {
    Alert.alert(
      "Revoke this API key?",
      `${apiKey.name} stops working straight away. This cannot be undone.`,
      [
        { style: "cancel", text: "Cancel" },
        {
          onPress: () => void revoke(apiKey),
          style: "destructive",
          text: "Revoke",
        },
      ]
    )
  }

  return (
    <SettingsGroup title="Agent connections">
      <SettingsBlock>
        <View style={{ gap: 8 }}>
          <TextField
            autoCapitalize="sentences"
            label="New key name"
            onChangeText={(value) => {
              setName(value)
              setError(null)
            }}
            placeholder="Claude Code"
            value={name}
          />
          <Button
            disabled={busy}
            label="Create key"
            onPress={() => void create()}
            variant="secondary"
          />
        </View>

        {error ? <ErrorNotice message={error} /> : null}

        {secret ? (
          <View
            style={{
              backgroundColor: colors.accentSoft,
              borderRadius: radii.card,
              gap: 8,
              padding: 14,
            }}
          >
            <AppText variant="heading">Save this API key now</AppText>
            <AppText tone="muted" variant="small">
              This is the only time the full key is shown. Copy it into your
              agent's configuration before you leave this screen.
            </AppText>
            <AppText selectable variant="mono">
              {secret.value}
            </AppText>
            <View
              style={{ alignItems: "center", flexDirection: "row", gap: 16 }}
            >
              <CopyButton label="Copy new key" value={secret.value} />
              <Pressable
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => setSecret(null)}
                style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
              >
                <AppText tone="accent" variant="small">
                  Done
                </AppText>
              </Pressable>
            </View>
          </View>
        ) : null}
      </SettingsBlock>

      {keysQuery.isLoading ? (
        <SettingsBlock>
          <AppText tone="muted" variant="small">
            Loading API keys…
          </AppText>
        </SettingsBlock>
      ) : null}

      {!keysQuery.isLoading && keys.length === 0 ? (
        <SettingsBlock>
          <AppText tone="muted" variant="small">
            No agent connections yet.
          </AppText>
        </SettingsBlock>
      ) : null}

      {keys.map((apiKey) =>
        editingId === apiKey.id ? (
          <SettingsBlock gap={12} key={apiKey.id}>
            <TextField
              autoCapitalize="sentences"
              label={`Name for ${apiKey.name}`}
              onChangeText={(value) => {
                setEditingName(value)
                setError(null)
              }}
              value={editingName}
            />
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Button
                disabled={busy}
                label="Save"
                onPress={() => void saveRename()}
                style={{ flex: 1 }}
              />
              <Button
                disabled={busy}
                label="Cancel"
                onPress={() => {
                  setEditingId(null)
                  setEditingName("")
                  setError(null)
                }}
                style={{ flex: 1 }}
                variant="secondary"
              />
            </View>
          </SettingsBlock>
        ) : (
          <ApiKeyRow
            apiKey={apiKey}
            disabled={busy}
            key={apiKey.id}
            onRename={() => beginRename(apiKey)}
            onRevoke={() => confirmRevoke(apiKey)}
          />
        )
      )}

      {keysQuery.error ? (
        <SettingsBlock>
          <ErrorNotice
            message={describeError(keysQuery.error)}
            onRetry={() => void keysQuery.refetch()}
          />
        </SettingsBlock>
      ) : null}
    </SettingsGroup>
  )
}
