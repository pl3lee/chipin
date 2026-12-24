import { renderToStaticMarkup } from "react-dom/server"
import { createMemoryRouter, RouterProvider } from "react-router"
import { expect, test, vi } from "vitest"
import { EmailSignIn } from "./email-sign-in"

test("accepts email input while waiting for hydration to enable sending", () => {
  const router = createMemoryRouter([
    {
      path: "/",
      element: <EmailSignIn codeStep={false} onCodeStepChange={vi.fn()} />,
    },
  ])
  const markup = renderToStaticMarkup(<RouterProvider router={router} />)

  expect(markup).toMatch(/<button\b[^>]*\sdisabled=""/)
  expect(markup).toMatch(/<input\b[^>]*\bname="email"/)
  expect(markup).not.toMatch(/<input\b[^>]*\s(?:disabled|readOnly)=""/)
})
