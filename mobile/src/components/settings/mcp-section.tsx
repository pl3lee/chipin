import { useState } from "react"
import { Linking, Pressable, ScrollView, View } from "react-native"

import { AppText } from "@/components/text"
import {
  MCP_CLIENTS,
  type McpClientId,
  mcpClient,
  mcpUrl,
} from "@/lib/settings-mcp"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { CopyButton } from "./copy-button"
import { SettingsBlock, SettingsGroup } from "./rows"

export function McpSection({ origin }: { origin: string }) {
  const { colors } = useTheme()
  const [clientId, setClientId] = useState<McpClientId>("claude-code")
  const client = mcpClient(clientId)
  const endpoint = mcpUrl(origin)
  const snippet = client.snippet(origin)

  return (
    <SettingsGroup title="Connect over MCP">
      <SettingsBlock>
        <View
          style={{
            backgroundColor: colors.cardAlt,
            borderRadius: radii.card,
            gap: 8,
            padding: 12,
          }}
        >
          <AppText tone="muted" variant="caption">
            MCP endpoint
          </AppText>
          <AppText selectable variant="mono">
            {endpoint}
          </AppText>
          <CopyButton
            accessibilityLabel="Copy the MCP endpoint"
            label="Copy endpoint"
            value={endpoint}
          />
        </View>

        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {MCP_CLIENTS.map((option) => {
            const selected = option.id === clientId

            return (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected }}
                key={option.id}
                onPress={() => setClientId(option.id)}
                style={({ pressed }) => ({
                  backgroundColor: selected ? colors.accentSoft : colors.card,
                  borderColor: selected ? colors.accent : colors.border,
                  borderRadius: radii.pill,
                  borderWidth: 1,
                  justifyContent: "center",
                  minHeight: 44,
                  opacity: pressed ? 0.6 : 1,
                  paddingHorizontal: 14,
                })}
              >
                <AppText tone={selected ? "accent" : "ink"} variant="small">
                  {option.label}
                </AppText>
              </Pressable>
            )
          })}
        </View>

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
              alignItems: "center",
              borderBottomColor: colors.border,
              borderBottomWidth: 1,
              flexDirection: "row",
              gap: 10,
              paddingHorizontal: 12,
              paddingVertical: 8,
            }}
          >
            <AppText style={{ flex: 1 }} tone="muted" variant="mono">
              {client.configPath}
            </AppText>
            <CopyButton
              accessibilityLabel={`Copy the ${client.label} config`}
              label="Copy config"
              value={snippet}
            />
          </View>
          <ScrollView contentContainerStyle={{ padding: 12 }} horizontal>
            <AppText selectable variant="mono">
              {snippet}
            </AppText>
          </ScrollView>
        </View>

        <AppText tone="muted" variant="small">
          Replace cik_your_api_key with a key you create above.
        </AppText>

        <Pressable
          accessibilityRole="link"
          hitSlop={8}
          onPress={() => {
            void Linking.openURL(new URL("/auth.md", origin).toString()).catch(
              () => undefined
            )
          }}
          style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
        >
          <AppText
            style={{ textDecorationLine: "underline" }}
            tone="accent"
            variant="small"
          >
            How agent registration works
          </AppText>
        </Pressable>
      </SettingsBlock>
    </SettingsGroup>
  )
}
