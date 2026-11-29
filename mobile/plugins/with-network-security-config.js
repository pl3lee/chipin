const { withAndroidManifest, withDangerousMod } = require("expo/config-plugins")
const { mkdir, writeFile } = require("node:fs/promises")
const path = require("node:path")

// A release build keeps cleartext for servers on this device only: the
// emulator's host loopback and the loopback names. Everything else needs TLS.
const NETWORK_SECURITY_CONFIG = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="false" />
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">localhost</domain>
    <domain includeSubdomains="false">127.0.0.1</domain>
    <domain includeSubdomains="false">10.0.2.2</domain>
  </domain-config>
</network-security-config>
`

const withManifestReference = (config) =>
  withAndroidManifest(config, (config) => {
    const application = config.modResults.manifest.application?.[0]
    if (application) {
      application.$["android:networkSecurityConfig"] =
        "@xml/network_security_config"
    }

    return config
  })

const withConfigFile = (config) =>
  withDangerousMod(config, [
    "android",
    async (config) => {
      const directory = path.join(
        config.modRequest.platformProjectRoot,
        "app",
        "src",
        "main",
        "res",
        "xml"
      )
      await mkdir(directory, { recursive: true })
      await writeFile(
        path.join(directory, "network_security_config.xml"),
        NETWORK_SECURITY_CONFIG
      )

      return config
    },
  ])

module.exports = (config) => {
  config = withManifestReference(config)
  config = withConfigFile(config)

  return config
}
