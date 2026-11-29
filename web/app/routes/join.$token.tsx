import type { LoaderFunctionArgs } from "react-router"
import { data, redirect, useLoaderData } from "react-router"

import { JoinGroup } from "~/features/groups/join-group"
import { getOptionalUser } from "~/lib/auth.server"

export const loader = async ({ params, request }: LoaderFunctionArgs) => {
  const { headers, user } = await getOptionalUser(request)

  if (!user) {
    const requestUrl = new URL(request.url)
    const returnTo = `${requestUrl.pathname}${requestUrl.search}`
    const search = new URLSearchParams({ return_to: returnTo })
    if (params.token) {
      search.set("invite", params.token)
    }

    throw redirect(`/auth/google/start?${search.toString()}`)
  }

  return data({ signedInAs: user.email ?? user.name }, { headers })
}

export default function JoinRoute() {
  const { signedInAs } = useLoaderData<typeof loader>()

  return <JoinGroup signedInAs={signedInAs} />
}
