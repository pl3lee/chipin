// dismissTo pops back to a screen already in the stack and drops everything above it, replace swaps this screen for its destination so Back skips it, and push adds a screen Back returns from.
export type OnboardingTarget =
  | { kind: "back" }
  | { kind: "dismissTo"; path: string }
  | { kind: "push"; path: string }
  | { kind: "replace"; path: string }
