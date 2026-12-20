import { type ReactNode, type Ref, useId } from "react"

export function SettingsSection({
  children,
  description,
  sectionRef,
  title,
}: {
  children: ReactNode
  description?: string
  sectionRef?: Ref<HTMLElement>
  title?: string
}) {
  const headingId = useId()
  return (
    <section
      aria-labelledby={title ? headingId : undefined}
      className="[section+&]:mt-10 [section+&]:border-border [section+&]:border-t [section+&]:pt-6"
      ref={sectionRef}
    >
      {title ? (
        <div className="mb-4">
          <h2
            className="font-medium text-muted-foreground text-sm"
            id={headingId}
          >
            {title}
          </h2>
          {description ? (
            <p className="mt-1 text-muted-foreground text-sm">{description}</p>
          ) : null}
        </div>
      ) : null}
      {children}
    </section>
  )
}
