import { usePathname } from "expo-router"
import { Component } from "react"

import { useGetV1Me } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { useSession } from "@/session/use-session"

import { useReplayConsent } from "./consent"
import { useModalOpen } from "./replay"
import {
  createTelemetryRuntime,
  type TelemetryRuntimeProps,
} from "./telemetry-runtime"

class TelemetryLifecycle extends Component<TelemetryRuntimeProps> {
  private readonly runtime = createTelemetryRuntime()

  override componentDidMount(): void {
    this.runtime.mount(this.props)
  }

  override componentDidUpdate(): void {
    this.runtime.update(this.props)
  }

  override componentWillUnmount(): void {
    this.runtime.unmount()
  }

  override render(): null {
    return null
  }
}

// TelemetryProvider wires the connected server's discovery answer to the
// client: it starts the SDK only while signed in, identifies the internal
// person id, binds replay consent to this server and person, samples once
// per session and records only on the home and main Settings surfaces. The
// lifecycle boundary runs those external updates after commit and stops the
// recording when the provider detaches.
export function TelemetryProvider() {
  const pathname = usePathname()
  const session = useSession()
  const modalOpen = useModalOpen()
  const consent = useReplayConsent()
  const signedIn = session.token !== null
  const meQuery = useGetV1Me({
    query: { enabled: signedIn, retry: false },
  })
  const personId = successData(meQuery.data?.data)?.id ?? null

  return (
    <TelemetryLifecycle
      config={session.telemetry}
      consent={consent}
      modalOpen={modalOpen}
      origin={session.origin}
      pathname={pathname || null}
      personId={personId}
      signedIn={signedIn}
    />
  )
}
