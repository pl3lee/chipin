// https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/
// "Images can't include alpha channels or transparencies" for the App Store,
// and Google Play asks for a 24-bit feature graphic:
// https://support.google.com/googleplay/android-developer/answer/1078870
// alpha "opaque" keeps the channel Play asks for and proves every pixel is solid.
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

// https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/
export const APP_STORE_SCREENSHOT_SETS = [
  {
    dir: "store/ios/medium",
    sizes: [
      [1206, 2622],
      [1179, 2556],
    ],
  },
  {
    dir: "store/ios/large",
    sizes: [
      [1320, 2868],
      [1290, 2796],
      [1260, 2736],
      [1284, 2778],
      [1242, 2688],
    ],
  },
]

export const APP_STORE_SCREENSHOT_LIMITS = {
  max: 10,
  min: 1,
}
