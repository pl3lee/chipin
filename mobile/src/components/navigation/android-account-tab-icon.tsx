import { Ionicons } from "@expo/vector-icons"
import { useState } from "react"
import { Image } from "react-native"

import { useGetV1Me } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { useAvatarSource } from "@/lib/avatar-source"

export function AndroidAccountTabIcon({
  color,
  size,
}: {
  color: string
  size: number
}) {
  const meQuery = useGetV1Me()
  const me = successData(meQuery.data?.data)
  const source = useAvatarSource(me?.avatar_url)
  const [failedUri, setFailedUri] = useState<string | null>(null)
  const photoUri = source?.uri

  if (!source || !photoUri || failedUri === photoUri) {
    return <Ionicons color={color} name="person-circle-outline" size={size} />
  }

  return (
    <Image
      accessibilityIgnoresInvertColors
      onError={() => setFailedUri(photoUri)}
      resizeMode="cover"
      source={source}
      style={{
        borderRadius: size / 2,
        height: size,
        width: size,
      }}
    />
  )
}
