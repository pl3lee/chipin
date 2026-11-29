import { useLocalSearchParams } from "expo-router"

import { ConversionDetail } from "@/components/conversion/conversion-detail"

export default function ConversionScreen() {
  const params = useLocalSearchParams<{ id: string }>()
  const conversionId = typeof params.id === "string" ? params.id : ""

  return <ConversionDetail conversionId={conversionId} />
}
