import type { LoaderFunctionArgs } from "react-router"
import { data, redirect, useLoaderData, useParams } from "react-router"

import { JoinGroup } from "~/features/groups/join-group"
import { getOptionalUser } from "~/lib/auth.server"
import { APP_STORE_ID } from "~/lib/open-in-app"

export const meta = () => [
  { title: "Join a group on ChipIn" },
  { content: `app-id=${APP_STORE_ID}`, name: "apple-itunes-app" },
]

export const loader = async ({ params, request }: LoaderFunctionArgs) => {
  const { headers, user } = await getOptionalUser(request)

  if (!user) {
    const requestUrl = new URL(request.url)
    const returnTo = `${requestUrl.pathname}${requestUrl.search}`
    const search = new URLSearchParams({ return_to: returnTo })
    if (params.token) {
      search.set("invite", params.token)
    }

    // Let the person pick Apple or Google. The old redirect went straight to
    // Google, which shut out Apple-only members following an invite.
    throw redirect(`/?${search.toString()}`)
  }

  return data(
    { signedInAs: user.email ?? user.name, signedInName: user.name },
    { headers }
  )
}

export default function JoinRoute() {
  const { signedInAs, signedInName } = useLoaderData<typeof loader>()

  const { token = "" } = useParams()
  return (
    <JoinGroup
      key={token}
      signedInAs={signedInAs}
      signedInName={signedInName}
      token={token}
    />
  )
}
