import type { ActionFunctionArgs } from "react-router"
import { redirectDocument } from "react-router"

import { logoutUser } from "~/lib/api.server"

export const action = async ({ request }: ActionFunctionArgs) => {
  const result = await logoutUser(request)

  if (!result.ok) {
    throw new Response(await result.response.text(), {
      headers: result.headers,
      status: result.response.status,
      statusText: result.response.statusText,
    })
  }

  return redirectDocument("/", { headers: result.headers })
}
