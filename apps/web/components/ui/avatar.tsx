import { cn, initials } from "@/lib/utils";

export function Avatar({
  name,
  color = "#17624a",
  src,
  size = 32,
  className,
}: {
  name: string;
  color?: string;
  src?: string | null;
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={cn("relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold text-white", className)}
      style={{ width: size, height: size, backgroundColor: color, fontSize: Math.max(10, size * 0.36) }}
      title={name}
    >
      {src ? <img src={src} alt={name} className="size-full object-cover" /> : initials(name)}
    </span>
  );
}

export function AvatarStack({ people, size = 26, max = 4 }: { people: { name: string; avatarColor: string; avatarUrl?: string | null }[]; size?: number; max?: number }) {
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <span className="flex items-center">
      {shown.map((person, index) => (
        <span key={`${person.name}-${index}`} className={cn("rounded-full ring-2 ring-card", index > 0 && "-ml-2")}>
          <Avatar name={person.name} color={person.avatarColor} src={person.avatarUrl} size={size} />
        </span>
      ))}
      {extra > 0 ? (
        <span
          className="-ml-2 inline-flex items-center justify-center rounded-full bg-paper-deep font-semibold text-muted ring-2 ring-card"
          style={{ width: size, height: size, fontSize: Math.max(9, size * 0.32) }}
        >
          +{extra}
        </span>
      ) : null}
    </span>
  );
}
