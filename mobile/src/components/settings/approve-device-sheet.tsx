import {
  clientHost,
  scopeAccessLines,
  UNVERIFIED_CLIENT,
} from "@chipin/core/agent-connection"
import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { Platform, View } from "react-native"
import { Button } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { Notice } from "@/components/notice"
import { Sheet } from "@/components/people/sheet"
import { AppText } from "@/components/text"
import { TextField } from "@/components/text-field"
import {
  getListV1OauthConnectionsQueryKey,
  useGetV1OauthDeviceRequestsByUserCode,
  usePostV1OauthDeviceRequestsUserCodeDecision,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import {
  connectedMessage,
  DENIED_MESSAGE,
  deviceRequestErrorMessage,
  formatUserCode,
  isUserCodeComplete,
} from "@/lib/device-approval"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"

import { DeviceCodeScanner } from "./device-code-scanner"

const startCode = (value: string): string => formatUserCode(value)
const startLookup = (value: string): string | null => {
  const code = startCode(value)
  return isUserCodeComplete(code) ? code : null
}

export function ApproveDeviceSheet({
  initialCode = "",
  onClose,
  visible,
}: {
  initialCode?: string
  onClose: () => void
  visible: boolean
}) {
  const queryClient = useQueryClient()
  const decideRequest = usePostV1OauthDeviceRequestsUserCodeDecision()
  const [code, setCode] = useState(() => startCode(initialCode))
  const [lookup, setLookup] = useState<string | null>(() =>
    startLookup(initialCode)
  )
  const [result, setResult] = useState<string | null>(null)
  const [decisionError, setDecisionError] = useState<string | null>(null)
  const [codeError, setCodeError] = useState<string | null>(null)
  const [scanning, setScanning] = useState(false)
  const [entry, setEntry] = useState({ initialCode, visible })

  const subscribed = useScreenSubscribed()
  const requestQuery = useGetV1OauthDeviceRequestsByUserCode(lookup ?? "", {
    query: { enabled: lookup !== null, retry: false, subscribed },
  })
  const request = lookup === null ? null : successData(requestQuery.data?.data)

  if (entry.visible !== visible || entry.initialCode !== initialCode) {
    setEntry({ initialCode, visible })
    if (!visible) {
      setScanning(false)
    } else {
      setCode(startCode(initialCode))
      setLookup(startLookup(initialCode))
      setResult(null)
      setDecisionError(null)
      setCodeError(null)
    }
  }

  const editCode = (value: string) => {
    setCode(formatUserCode(value))
    setLookup(null)
    setDecisionError(null)
    setCodeError(null)
  }

  const lookUp = () => {
    if (!isUserCodeComplete(code)) {
      setCodeError("Enter the code.")
      return
    }
    setCodeError(null)
    if (lookup === code) {
      void requestQuery.refetch()
      return
    }
    setLookup(code)
  }

  const scanned = (value: string) => {
    setScanning(false)
    setCode(value)
    setLookup(value)
    setDecisionError(null)
    setCodeError(null)
  }

  const decide = async (approve: boolean) => {
    if (lookup === null) {
      return
    }
    setDecisionError(null)
    try {
      await decideRequest.mutateAsync({ data: { approve }, userCode: lookup })
      await queryClient.invalidateQueries({
        queryKey: getListV1OauthConnectionsQueryKey(),
      })
      setResult(
        approve
          ? connectedMessage(request?.client.name ?? "The agent")
          : DENIED_MESSAGE
      )
    } catch (caught) {
      setDecisionError(deviceRequestErrorMessage(caught))
    }
  }

  const host = request === null ? null : clientHost(request.client)
  const showCode = result === null && request === null

  return (
    <Sheet onClose={onClose} title="Approve a device" visible={visible}>
      {showCode ? (
        <View style={{ gap: 12 }}>
          <AppText tone="muted" variant="small">
            Type the code your agent shows.
          </AppText>
          <TextField
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect={false}
            error={
              lookup !== null && requestQuery.error
                ? deviceRequestErrorMessage(requestQuery.error)
                : codeError
            }
            hint="Enter the eight-character code to continue."
            keyboardType={
              Platform.OS === "android" ? "visible-password" : "ascii-capable"
            }
            label="Code"
            onChangeText={editCode}
            onSubmitEditing={lookUp}
            placeholder="XXXX-XXXX"
            returnKeyType="go"
            value={code}
          />
          <Button
            label="Continue"
            loading={requestQuery.isFetching}
            onPress={lookUp}
          />
          <Button
            label="Scan QR code"
            onPress={() => setScanning(true)}
            variant="secondary"
          />
        </View>
      ) : null}

      {request !== null && result === null ? (
        <View style={{ gap: 10 }}>
          <AppText variant="title">{request.client.name}</AppText>
          {host === null ? null : (
            <AppText tone="muted" variant="small">
              {host}
            </AppText>
          )}
          <Notice message={UNVERIFIED_CLIENT} tone="info" />
          <AppText variant="small">
            Approve only if you started this request and trust this agent.
          </AppText>
          <AppText accessibilityRole="header" variant="heading">
            Requested permissions
          </AppText>
          <View style={{ gap: 6 }}>
            {scopeAccessLines(request.scopes).map((line) => (
              <View key={line} style={{ flexDirection: "row", gap: 8 }}>
                <AppText tone="muted">•</AppText>
                <AppText style={{ flex: 1 }} tone="muted" variant="small">
                  {line}
                </AppText>
              </View>
            ))}
          </View>

          {decisionError ? <ErrorNotice message={decisionError} /> : null}

          <View style={{ flexDirection: "row", gap: 10, marginTop: 6 }}>
            <Button
              disabled={decideRequest.isPending}
              label="Allow"
              loading={decideRequest.isPending}
              onPress={() => void decide(true)}
              style={{ flex: 1 }}
            />
            <Button
              disabled={decideRequest.isPending}
              label="Deny"
              onPress={() => void decide(false)}
              style={{ flex: 1 }}
              variant="secondary"
            />
          </View>
        </View>
      ) : null}

      {result !== null ? (
        <View style={{ gap: 16 }}>
          <AppText variant="heading">{result}</AppText>
          <Button label="Done" onPress={onClose} />
        </View>
      ) : null}

      {/* The scanner is a second Modal, and React Native 0.88.1 presents it from
          the nearest view controller up the view hierarchy
          (RCTModalHostViewComponentView.mm:157). Declared here it presents from
          this sheet's, which is free; declared next to the sheet it would
          present from the screen's, which iOS refuses while it presents the
          sheet.
          https://reactnative.dev/docs/modal */}
      <DeviceCodeScanner
        onClose={() => setScanning(false)}
        onScan={scanned}
        visible={scanning}
      />
    </Sheet>
  )
}
