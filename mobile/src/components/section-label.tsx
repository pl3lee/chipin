import { AppText } from "./text"

export function SectionLabel({ children }: { children: string }) {
  return (
    <AppText style={{ marginBottom: 8 }} tone="muted" variant="small">
      {children}
    </AppText>
  )
}
