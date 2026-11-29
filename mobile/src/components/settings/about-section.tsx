import Constants from "expo-constants"
import * as WebBrowser from "expo-web-browser"

import { SettingsGroup, SettingsRow } from "@/components/settings/rows"
import { type LegalPage, legalUrl } from "@/lib/legal-links"

const version = Constants.expoConfig?.version ?? "0.1.0"

const openPage = (page: LegalPage) => () => {
  void WebBrowser.openBrowserAsync(legalUrl(page))
}

export function AboutSection() {
  return (
    <SettingsGroup title="About">
      <SettingsRow
        accessibilityHint="Opens the privacy policy on getchipin.app"
        label="Privacy policy"
        onPress={openPage("privacy")}
      />
      <SettingsRow
        accessibilityHint="Opens the terms of use on getchipin.app"
        label="Terms of use"
        onPress={openPage("terms")}
      />
      <SettingsRow
        accessibilityHint="Opens the support page on getchipin.app"
        detail="support@getchipin.app"
        label="Support"
        onPress={openPage("support")}
      />
      <SettingsRow detail={version} label="Version" />
    </SettingsGroup>
  )
}
