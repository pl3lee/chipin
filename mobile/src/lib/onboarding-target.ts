export type OnboardingTarget =
  | { kind: "back" }
  | { kind: "dismissTo"; path: string }
  | { kind: "push"; path: string }
  | { kind: "replace"; path: string }
