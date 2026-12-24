import { renderToStaticMarkup } from "react-dom/server"
import { expect, test, vi } from "vitest"
import { EmailCodeStep } from "./email-code-step"

test("shows address correction before code entry and a minute-based resend wait", () => {
  const markup = renderToStaticMarkup(
    <EmailCodeStep
      busy={false}
      code=""
      email="person@example.com"
      onCodeChange={vi.fn()}
      onDifferentEmail={vi.fn()}
      onResend={vi.fn()}
      onSubmitCode={vi.fn()}
      secondsLeft={60}
      submitLabel="Sign in"
    />
  )

  expect(markup).toMatch(
    /<p[^>]*role="timer"[^>]*>Resend available in 1:00<\/p>/
  )
  expect(markup).not.toContain("Resend code")
  expect(markup.indexOf("Change address")).toBeGreaterThan(
    markup.indexOf("person@example.com")
  )
  expect(markup.indexOf("Change address")).toBeLessThan(
    markup.indexOf('autoComplete="one-time-code"')
  )
})
