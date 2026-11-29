import { parseServerAddress, ServerUrlError } from "./server-url"

export type ServerAddressState = {
  httpsError: string | null
  insecure: boolean
}

// Live feedback for the address field: a release build says up front why a
// plain-http address on the internet is refused, and a development build keeps
// the unencrypted-traffic warning. Everything else is reported on submit.
export const describeServerAddress = (
  input: string,
  options: { release: boolean }
): ServerAddressState => {
  try {
    const address = parseServerAddress(input, {
      allowRemoteHttp: !options.release,
    })

    return { httpsError: null, insecure: address.insecure }
  } catch (error) {
    if (error instanceof ServerUrlError && error.code === "insecure_http") {
      return { httpsError: error.message, insecure: false }
    }

    return { httpsError: null, insecure: false }
  }
}
