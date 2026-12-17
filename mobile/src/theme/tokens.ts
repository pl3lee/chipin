export type ThemeColors = {
  accent: string
  accentSoft: string
  border: string
  fieldBorder: string
  card: string
  cardAlt: string
  ink: string
  inverse: string
  muted: string
  onAccent: string
  owe: string
  oweSoft: string
  owed: string
  owedSoft: string
  overlay: string
  page: string
  warning: string
  warningSoft: string
}

export const palettes: { dark: ThemeColors; light: ThemeColors } = {
  light: {
    accent: "#2F5D4B",
    accentSoft: "#E4EDE6",
    border: "#E4DACA",
    fieldBorder: "#8A765E",
    card: "#FFFDF8",
    cardAlt: "#F2EBDF",
    ink: "#2B2620",
    inverse: "#FBF8F1",
    muted: "#6C6357",
    onAccent: "#FBF8F1",
    owe: "#A9542F",
    oweSoft: "#F7E8DF",
    owed: "#2F7A52",
    owedSoft: "#E5F0E7",
    overlay: "rgba(43, 38, 32, 0.35)",
    page: "#F7F2E8",
    warning: "#92400E",
    warningSoft: "#FEF3C7",
  },
  dark: {
    accent: "#8FC7AC",
    accentSoft: "#22332B",
    border: "#5E564F",
    fieldBorder: "#A08B70",
    card: "#211E1A",
    cardAlt: "#2A2621",
    ink: "#F3EDE2",
    inverse: "#171512",
    muted: "#ABA193",
    onAccent: "#10201A",
    owe: "#E5A184",
    oweSoft: "#33231C",
    owed: "#8BC7A3",
    owedSoft: "#1E2E25",
    overlay: "rgba(0, 0, 0, 0.45)",
    page: "#171512",
    warning: "#FCD34D",
    warningSoft: "#451A03",
  },
}

export const fontFamilies = {
  body: "Geist_400Regular",
  bodyMedium: "Geist_500Medium",
  display: "BricolageGrotesque_600SemiBold",
  mono: "GeistMono_400Regular",
  monoMedium: "GeistMono_500Medium",
} as const

export const radii = {
  card: 12,
  control: 10,
  pill: 999,
} as const

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
} as const
