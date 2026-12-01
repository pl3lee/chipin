// https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/
// "Images can't include alpha channels or transparencies" for the App Store,
// and Google Play asks for a 24-bit feature graphic:
// https://support.google.com/googleplay/android-developer/answer/1078870
export const TARGETS = [
  {
    alpha: "none",
    height: 1024,
    output: "assets/icon.png",
    source: "assets/src/icon-light.svg",
    width: 1024,
  },
  {
    alpha: "none",
    height: 1024,
    output: "assets/icon-dark.png",
    source: "assets/src/icon-dark.svg",
    width: 1024,
  },
  {
    alpha: "none",
    height: 1024,
    output: "assets/icon-tinted.png",
    source: "assets/src/icon-tinted.svg",
    width: 1024,
  },
  {
    alpha: "present",
    height: 1024,
    output: "assets/android-foreground.png",
    safeCircle: 313,
    source: "assets/src/android-foreground.svg",
    width: 1024,
  },
  {
    alpha: "present",
    height: 1024,
    output: "assets/android-monochrome.png",
    safeCircle: 313,
    source: "assets/src/android-monochrome.svg",
    width: 1024,
  },
  {
    alpha: "present",
    height: 1024,
    output: "assets/splash-icon.png",
    source: "assets/src/splash-light.svg",
    width: 1024,
  },
  {
    alpha: "present",
    height: 1024,
    output: "assets/splash-icon-dark.png",
    source: "assets/src/splash-dark.svg",
    width: 1024,
  },
  {
    alpha: "opaque",
    height: 512,
    maxBytes: 1024 * 1024,
    output: "store/play-icon.png",
    source: "store/src/play-icon.svg",
    width: 512,
  },
  {
    alpha: "none",
    height: 500,
    output: "store/feature-graphic.png",
    source: "store/src/feature-graphic.svg",
    width: 1024,
  },
]

// https://support.google.com/googleplay/android-developer/answer/1078870
export const SCREENSHOT_LIMITS = {
  aspect: 2.3,
  dir: "store/android",
  max: 8,
  maxBytes: 8 * 1024 * 1024,
  maxSide: 3840,
  min: 2,
  minSide: 320,
}

export const SHOTS = [
  { caption: "See who owes whom", file: "01-home.png" },
  { caption: "Bills in one place", file: "02-group.png" },
  { caption: "Split it your way", file: "03-split.png" },
  { caption: "Mix currencies", file: "04-currency.png" },
  { caption: "Record it when you pay", file: "05-settle-up.png" },
]

// https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/
const IPHONE_SIZES = [
  [1179, 2556],
  [1206, 2622],
  [1242, 2688],
  [1260, 2736],
  [1284, 2778],
  [1290, 2796],
  [1320, 2868],
]

// Play's large-format placements take 9:16 portrait screenshots only:
// https://support.google.com/googleplay/android-developer/answer/9866151
export const SCREENSHOT_SETS = [
  {
    optional: false,
    outputs: [
      { dir: "store/android", height: 2560, panel: "bleed", width: 1440 },
    ],
    raw: "store/raw/android",
    rawSizes: [[1440, 3120]],
  },
  {
    optional: true,
    outputs: [
      { dir: "store/ios/medium", height: 2622, panel: "whole", width: 1206 },
      { dir: "store/ios/large", height: 2868, panel: "whole", width: 1320 },
    ],
    raw: "store/raw/ios",
    rawSizes: IPHONE_SIZES,
  },
]
