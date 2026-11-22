export const CURRENCIES = [
  "USD", "EUR", "GBP", "CAD", "AUD", "JPY", "INR", "CHF", "SEK", "NOK", "DKK", "PLN", "SGD", "HKD", "NZD", "BRL", "MXN", "ZAR",
];

export const LOCALES: { value: string; label: string }[] = [
  { value: "en-US", label: "English (United States)" },
  { value: "en-GB", label: "English (United Kingdom)" },
  { value: "de-DE", label: "Deutsch (Deutschland)" },
  { value: "fr-FR", label: "Français (France)" },
  { value: "es-ES", label: "Español (España)" },
  { value: "pt-BR", label: "Português (Brasil)" },
  { value: "it-IT", label: "Italiano (Italia)" },
  { value: "nl-NL", label: "Nederlands (Nederland)" },
  { value: "sv-SE", label: "Svenska (Sverige)" },
  { value: "ja-JP", label: "日本語 (日本)" },
];

export const TIMEZONES = [
  "UTC", "America/Los_Angeles", "America/Denver", "America/Chicago", "America/New_York", "America/Toronto", "America/Sao_Paulo",
  "Europe/London", "Europe/Dublin", "Europe/Lisbon", "Europe/Madrid", "Europe/Paris", "Europe/Berlin", "Europe/Amsterdam",
  "Europe/Stockholm", "Europe/Warsaw", "Africa/Lagos", "Africa/Johannesburg", "Asia/Dubai", "Asia/Kolkata", "Asia/Singapore",
  "Asia/Tokyo", "Australia/Sydney", "Pacific/Auckland",
];

export const AVATAR_COLORS = [
  "#17624a", "#0f4534", "#d9553a", "#b4654a", "#c98a1f", "#8a7d5c", "#3c382e", "#6c8a72", "#2f5d8a", "#7a4a6b",
];

export const SPLIT_METHODS: { value: "equal" | "shares" | "percent" | "exact" | "adjustment" | "itemized"; label: string; hint: string }[] = [
  { value: "equal", label: "Equally", hint: "The default for most shared bills" },
  { value: "shares", label: "By shares", hint: "Weights like 2 : 1 : 1" },
  { value: "percent", label: "By percent", hint: "Percentages that total 100" },
  { value: "exact", label: "Exact amounts", hint: "Type each person's number" },
  { value: "adjustment", label: "Adjustment", hint: "Split evenly, then nudge by ± amounts" },
  { value: "itemized", label: "Itemized", hint: "One line per item, shared per person" },
];

export const NOTIFICATION_OPTIONS: { key: string; label: string; description: string }[] = [
  { key: "expenseAdded", label: "Expense added", description: "Someone adds an expense in one of your groups" },
  { key: "expenseEdited", label: "Expense edited", description: "An amount, payer or split changes" },
  { key: "expenseDeleted", label: "Expense deleted", description: "An expense you're part of is removed" },
  { key: "comments", label: "Comments", description: "Someone comments on an expense you're in" },
  { key: "settlement", label: "Settlements", description: "A payment is recorded to or from you" },
  { key: "groupInvite", label: "Invites", description: "You're added to a group or a friend accepts" },
  { key: "weeklyDigest", label: "Weekly digest", description: "A Monday summary of balances and spend" },
  { key: "reminders", label: "Reminders", description: "Nudges about unsettled balances" },
];
