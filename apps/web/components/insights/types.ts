/** Shared view models for the analytics surfaces (insights, budgets, recurring, search). */

export interface GroupOption {
  id: string;
  name: string;
  emoji: string;
  currency: string;
}

export interface MemberOption {
  memberId: string;
  name: string;
  avatarColor: string;
  isMe: boolean;
}

export interface GroupWithMembers extends GroupOption {
  members: MemberOption[];
}

export interface CategoryOption {
  id: string;
  name: string;
  icon: string;
  color: string;
}

/**
 * Warm chart palette. Category colours are used when the category defines one; otherwise slices
 * fall back to this sequence so a chart never looks like a default library theme.
 */
export const CHART_COLORS = [
  "#17624a",
  "#d9553a",
  "#c98a1f",
  "#3c382e",
  "#6c8a72",
  "#b4654a",
  "#8a7d5c",
  "#0f4534",
  "#a3ae94",
  "#726c5c",
] as const;

/**
 * Categories store a lucide icon *name* ("utensils"), not an emoji. Charts and lists should never
 * print the raw name, so map the known names to glyphs and pass real emoji through untouched.
 */
const CATEGORY_GLYPHS: Record<string, string> = {
  home: "🏠",
  rent: "🏠",
  plane: "✈️",
  travel: "🧳",
  utensils: "🍴",
  dining: "🍴",
  restaurant: "🍴",
  zap: "⚡",
  utilities: "💡",
  "shopping-basket": "🛒",
  groceries: "🛒",
  ticket: "🎟️",
  fun: "🎉",
  "tram-front": "🚋",
  transport: "🚆",
  train: "🚆",
  car: "🚗",
  bus: "🚌",
  bike: "🚲",
  ship: "🚢",
  fuel: "⛽",
  bed: "🛏️",
  stay: "🛏️",
  hotel: "🏨",
  sofa: "🛋️",
  household: "🧹",
  receipt: "🧾",
  heart: "❤️",
  health: "🩺",
  gift: "🎁",
  coffee: "☕",
  music: "🎵",
  dumbbell: "🏋️",
  dog: "🐶",
  cat: "🐱",
  baby: "🍼",
  book: "📚",
  briefcase: "💼",
  pill: "💊",
  phone: "📱",
  shirt: "👕",
  wrench: "🔧",
  wifi: "📶",
  droplet: "💧",
  flame: "🔥",
  leaf: "🌿",
  tag: "🏷️",
  wallet: "👛",
  "credit-card": "💳",
  "piggy-bank": "🐖",
  "graduation-cap": "🎓",
  beer: "🍺",
  pizza: "🍕",
  smile: "🙂",
  percent: "💸",
  "arrow-left-right": "🔁",
  gamepad: "🎮",
  camera: "📷",
  film: "🎬",
  palette: "🎨",
  scissors: "✂️",
};

export function categoryGlyph(icon?: string | null): string {
  if (!icon) return "🧾";
  // Emoji (or any non-ascii glyph) is already displayable. Variation selectors are dropped: many
  // Linux font stacks render the VS16 form as tofu even when the base emoji exists.
  if (!/^[a-z0-9-]+$/i.test(icon)) return icon.replace(/\uFE0F/g, "");
  return (CATEGORY_GLYPHS[icon.toLowerCase()] ?? "🧾").replace(/\uFE0F/g, "");
}

export function chartColor(index: number, preferred?: string | null): string {
  if (preferred && /^#[0-9a-fA-F]{6}$/.test(preferred)) return preferred;
  return CHART_COLORS[index % CHART_COLORS.length] ?? CHART_COLORS[0];
}
