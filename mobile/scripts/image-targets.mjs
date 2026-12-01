// Every image the pipeline generates, and the size its destination asks for.
// The renderer reads this list to produce the files; the check reads the same
// list to prove what is committed. The limits, with the store page each comes
// from, are in ../store/README.md.
//
// opaque drops the alpha channel: the App Store refuses an icon that has one
// (https://developer.apple.com/help/app-store-connect/reference/screenshot-specifications/
// says "Images can't include alpha channels or transparencies"), and Google
// Play wants a 24-bit feature graphic with no alpha
// (https://support.google.com/googleplay/android-developer/answer/1078870).

export const TARGETS = [
  {
    height: 1024,
    opaque: true,
    output: "assets/icon.png",
    source: "assets/src/icon-light.svg",
    width: 1024,
  },
  {
    height: 1024,
    opaque: true,
    output: "assets/icon-dark.png",
    source: "assets/src/icon-dark.svg",
    width: 1024,
  },
  {
    height: 1024,
    opaque: true,
    output: "assets/icon-tinted.png",
    source: "assets/src/icon-tinted.svg",
    width: 1024,
  },
  {
    height: 1024,
    output: "assets/android-foreground.png",
    source: "assets/src/android-foreground.svg",
    width: 1024,
  },
  {
    height: 1024,
    output: "assets/android-monochrome.png",
    source: "assets/src/android-monochrome.svg",
    width: 1024,
  },
  {
    height: 1024,
    output: "assets/splash-icon.png",
    source: "assets/src/splash-light.svg",
    width: 1024,
  },
  {
    height: 1024,
    output: "assets/splash-icon-dark.png",
    source: "assets/src/splash-dark.svg",
    width: 1024,
  },
  {
    height: 512,
    maxBytes: 1024 * 1024,
    opaque: true,
    output: "store/play-icon.png",
    source: "store/src/play-icon.svg",
    width: 512,
  },
  {
    height: 500,
    opaque: true,
    output: "store/feature-graphic.png",
    source: "store/src/feature-graphic.svg",
    width: 1024,
  },
]

// Google Play's phone screenshots.
// https://support.google.com/googleplay/android-developer/answer/1078870
export const SCREENSHOT_LIMITS = {
  aspect: 2.3,
  maxBytes: 8 * 1024 * 1024,
  maxSide: 3840,
  minSide: 320,
  dir: "store/android",
  max: 8,
  min: 2,
}

// Apple's accepted iPhone screenshot sizes in portrait, from
// https://developer.apple.com/help/app-store-connect/reference/screenshot-specifications/
// The first two are the required "iPhone with Dynamic Island (medium display)",
// which is what a current phone shoots; the larger two are the big displays.
export const APP_STORE_PHONE_SIZES = [
  [1206, 2622],
  [1179, 2556],
  [1320, 2868],
  [1290, 2796],
]

// At least one picture must be one of these: the larger displays are accepted
// but do not replace the required medium size.
export const APP_STORE_REQUIRED_PHONE_SIZES = [
  [1206, 2622],
  [1179, 2556],
]

export const APP_STORE_SCREENSHOT_LIMITS = {
  dir: "store/ios",
  max: 10,
  min: 1,
}
