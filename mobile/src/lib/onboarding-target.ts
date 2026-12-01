// Where an onboarding screen goes next. The screens translate it into a router
// call, so the decision itself stays a pure function a unit test can read.
// "navigate" returns to a screen the app already has underneath the flow (the
// tabs), "replace" puts a new screen where the flow stood (the group editor),
// and "push" moves on to the next step.
export type OnboardingTarget =
  | { kind: "back" }
  | { kind: "navigate"; path: string }
  | { kind: "push"; path: string }
  | { kind: "replace"; path: string }
