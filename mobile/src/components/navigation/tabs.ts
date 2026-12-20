export const TAB_ROUTES = {
  home: "index",
  groups: "groups",
  friends: "friends",
  activity: "activity",
  account: "settings",
} as const

export const TAB_LABELS = {
  index: "Home",
  groups: "Groups",
  friends: "Friends",
  activity: "Activity",
  settings: "Account",
} as const

export const IOS_TAB_SYMBOLS = {
  home: { default: "house", selected: "house.fill" },
  groups: { default: "person.3", selected: "person.3.fill" },
  friends: { default: "person.2", selected: "person.2.fill" },
  activity: { default: "bell", selected: "bell.fill" },
  account: {
    default: "person.crop.circle",
    selected: "person.crop.circle.fill",
  },
} as const

export const unreadBadgeValue = (
  unreadCount: number | undefined
): string | undefined =>
  unreadCount !== undefined && unreadCount > 0 ? String(unreadCount) : undefined
