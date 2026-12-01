// Where an onboarding screen goes next: "navigate" returns to a screen already
// under the flow, "replace" swaps the flow's own screen, "push" adds a step.
export type OnboardingTarget =
  | { kind: "back" }
  | { kind: "navigate"; path: string }
  | { kind: "push"; path: string }
  | { kind: "replace"; path: string }
