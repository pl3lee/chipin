import type { ReactNode } from "react"

export function SettingsSection({
  children,
  description,
  headingId,
  title,
}: {
  children: ReactNode
  description?: string
  headingId?: string
  title?: string
}) {
  return (
    <section
      aria-labelledby={headingId}
      className="[section+&]:mt-10 [section+&]:border-border [section+&]:border-t [section+&]:pt-6"
    >
      {title ? (
        <>
          <h2
            className="font-medium text-muted-foreground text-sm"
            id={headingId}
          >
            {title}
          </h2>
          {description ? (
            <p className="mt-1 text-muted-foreground text-sm">{description}</p>
          ) : null}
        </>
      ) : null}
      {children}
    </section>
  )
}
