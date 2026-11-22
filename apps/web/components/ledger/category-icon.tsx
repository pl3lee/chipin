import type { CategoryDTO } from "@chipin/contracts";
import {
  Baby,
  Banknote,
  Bed,
  Briefcase,
  Bus,
  Cake,
  Car,
  Coffee,
  CreditCard,
  Dumbbell,
  Film,
  Fuel,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  Landmark,
  Music,
  PartyPopper,
  PawPrint,
  Pizza,
  Plane,
  Receipt,
  Repeat,
  Scale,
  Ship,
  ShoppingBag,
  ShoppingBasket,
  ShoppingCart,
  Sofa,
  Smartphone,
  Sparkles,
  Store,
  Tag,
  Ticket,
  Train,
  TramFront,
  Users,
  Utensils,
  Wallet,
  Wifi,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

const ICONS: Record<string, LucideIcon> = {
  receipt: Receipt,
  utensils: Utensils,
  restaurant: Utensils,
  food: Utensils,
  pizza: Pizza,
  coffee: Coffee,
  car: Car,
  transport: Car,
  bus: Bus,
  train: Train,
  plane: Plane,
  travel: Plane,
  ship: Ship,
  fuel: Fuel,
  home: Home,
  rent: Home,
  bed: Bed,
  shopping: ShoppingBag,
  "shopping-bag": ShoppingBag,
  "shopping-basket": ShoppingBasket,
  groceries: ShoppingCart,
  sofa: Sofa,
  "tram-front": TramFront,
  store: Store,
  gift: Gift,
  ticket: Ticket,
  entertainment: Ticket,
  film: Film,
  music: Music,
  "party-popper": PartyPopper,
  cake: Cake,
  "heart-pulse": HeartPulse,
  health: HeartPulse,
  fitness: Dumbbell,
  dumbbell: Dumbbell,
  briefcase: Briefcase,
  work: Briefcase,
  "graduation-cap": GraduationCap,
  education: GraduationCap,
  baby: Baby,
  kids: Baby,
  "paw-print": PawPrint,
  pets: PawPrint,
  wrench: Wrench,
  utilities: Zap,
  zap: Zap,
  wifi: Wifi,
  smartphone: Smartphone,
  "credit-card": CreditCard,
  banknote: Banknote,
  wallet: Wallet,
  "piggy-bank": Wallet,
  landmark: Landmark,
  tax: Landmark,
  scale: Scale,
  insurance: Scale,
  tag: Tag,
  repeat: Repeat,
  subscription: Repeat,
  sparkles: Sparkles,
  users: Users,
  other: Receipt,
};

/** Map a contract category icon name to a Lucide icon; unknown names fall back to a receipt. */
export function iconForName(name: string | null | undefined): LucideIcon {
  if (!name) return Receipt;
  return ICONS[name.toLowerCase()] ?? Receipt;
}

function looksLikeEmoji(value: string): boolean {
  return value.length <= 4 && !/^[a-z0-9-]+$/i.test(value);
}

export function CategoryIcon({
  category,
  size = 36,
  className,
}: {
  category: CategoryDTO | null | undefined;
  size?: number;
  className?: string;
}) {
  const color = category?.color ?? "#17624a";
  const Icon = iconForName(category?.icon);
  const glyph = category?.icon && looksLikeEmoji(category.icon) ? category.icon : null;
  return (
    <span
      className={cn("grid shrink-0 place-items-center rounded-xl", className)}
      style={{
        width: size,
        height: size,
        backgroundColor: color + "1a",
        color,
        fontSize: Math.round(size * 0.46),
      }}
      aria-hidden="true"
    >
      {glyph ? <span>{glyph}</span> : <Icon style={{ width: Math.round(size * 0.48), height: Math.round(size * 0.48) }} strokeWidth={1.8} />}
    </span>
  );
}
