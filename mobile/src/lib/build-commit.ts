/** Lets CI prove which commit a JS bundle was built from. Empty outside CI. */
export const buildCommit = process.env.EXPO_PUBLIC_BUILD_COMMIT ?? ""
