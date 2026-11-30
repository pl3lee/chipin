import type { ActionFunctionArgs } from "react-router"
import { redirect } from "react-router"

import { deleteAccount } from "~/lib/api.server"

export const action = async ({ request }: ActionFunctionArgs) => {
  const result = await deleteAccount(request)

  if (!result.ok) {
    throw new Response(await result.response.text(), {
      headers: result.headers,
      status: result.response.status,
      statusText: result.response.statusText,
    })
  }

  return redirect("/account-deleted", { headers: result.headers })
}
