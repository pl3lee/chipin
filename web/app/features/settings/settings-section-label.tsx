export function SettingsSectionLabel({
  description,
  headingId,
  title,
}: {
  description?: string
  headingId?: string
  title: string
}) {
  return (
    <>
      <h2 className="font-medium text-muted-foreground text-sm" id={headingId}>
        {title}
      </h2>
      {description ? (
        <p className="mt-1 text-muted-foreground text-sm">{description}</p>
      ) : null}
    </>
  )
}
