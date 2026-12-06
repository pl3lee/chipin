import type { LucideIcon } from "lucide-react-native"
import {
  ArrowLeftRight,
  Baby,
  BedDouble,
  Car,
  CarTaxiFront,
  Clapperboard,
  Coffee,
  Fuel,
  Gamepad2,
  Gift,
  GraduationCap,
  HandCoins,
  House,
  Music,
  PawPrint,
  Plane,
  Plug,
  Receipt,
  Repeat,
  Shield,
  Shirt,
  ShoppingBasket,
  Sofa,
  SprayCan,
  SquareParking,
  Stethoscope,
  Ticket,
  TrainFront,
  Utensils,
  Wifi,
  Wine,
  Wrench,
} from "lucide-react-native"
import { View } from "react-native"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

type Section =
  | "entertainment"
  | "food"
  | "home"
  | "life"
  | "other"
  | "transport"
  | "travel"

const ICONS: Record<string, LucideIcon> = {
  activities: Ticket,
  conversion: ArrowLeftRight,
  baby: Baby,
  bed: BedDouble,
  car: Car,
  childcare: Baby,
  clothing: Shirt,
  coffee: Coffee,
  dining: Utensils,
  drinks: Wine,
  education: GraduationCap,
  entertainment: Clapperboard,
  flights: Plane,
  fuel: Fuel,
  furniture: Sofa,
  games: Gamepad2,
  general: Receipt,
  gifts: Gift,
  groceries: ShoppingBasket,
  household: SprayCan,
  insurance: Shield,
  internet: Wifi,
  lodging: BedDouble,
  maintenance: Wrench,
  medical: Stethoscope,
  music: Music,
  parking: SquareParking,
  payment: HandCoins,
  pets: PawPrint,
  rent: House,
  subscriptions: Repeat,
  taxi: CarTaxiFront,
  transit: TrainFront,
  utilities: Plug,
}

const SECTIONS: Record<string, Section> = {
  activities: "travel",
  conversion: "other",
  baby: "life",
  childcare: "life",
  clothing: "life",
  coffee: "food",
  dining: "food",
  drinks: "food",
  education: "life",
  entertainment: "entertainment",
  flights: "transport",
  fuel: "transport",
  furniture: "home",
  games: "entertainment",
  gifts: "life",
  groceries: "food",
  household: "home",
  insurance: "life",
  internet: "home",
  lodging: "travel",
  maintenance: "home",
  medical: "life",
  music: "entertainment",
  parking: "transport",
  payment: "other",
  pets: "home",
  rent: "home",
  sports: "entertainment",
  subscriptions: "life",
  taxi: "transport",
  transit: "transport",
  utilities: "home",
}

const SECTION_COLORS: Record<
  Section,
  { background: string; darkBackground: string; darkIcon: string; icon: string }
> = {
  entertainment: {
    background: "#F5ECD6",
    darkBackground: "#302A1B",
    darkIcon: "#B08832",
    icon: "#B08832",
  },
  food: {
    background: "#F6E7D8",
    darkBackground: "#33261B",
    darkIcon: "#C97B3F",
    icon: "#C97B3F",
  },
  home: {
    background: "#E3EBDD",
    darkBackground: "#22301F",
    darkIcon: "#52825B",
    icon: "#4F7D57",
  },
  life: {
    background: "#F6E3E8",
    darkBackground: "#332027",
    darkIcon: "#A65A6E",
    icon: "#A65A6E",
  },
  other: {
    background: "#E9E9E4",
    darkBackground: "#262824",
    darkIcon: "#6F756F",
    icon: "#6F756F",
  },
  transport: {
    background: "#E1E9F4",
    darkBackground: "#1D2735",
    darkIcon: "#4D73AC",
    icon: "#4A6FA5",
  },
  travel: {
    background: "#EEE5F6",
    darkBackground: "#2A2035",
    darkIcon: "#8160B0",
    icon: "#7A5AA6",
  },
}

export function CategoryIcon({
  category,
  size = 34,
}: {
  category: string
  size?: number
}) {
  const { scheme } = useTheme()
  const Icon = ICONS[category] ?? Receipt
  const section = SECTIONS[category] ?? "other"
  const palette = SECTION_COLORS[section]

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={{
        alignItems: "center",
        backgroundColor:
          scheme === "dark" ? palette.darkBackground : palette.background,
        borderRadius: radii.control,
        height: size,
        justifyContent: "center",
        width: size,
      }}
    >
      <Icon
        color={scheme === "dark" ? palette.darkIcon : palette.icon}
        size={size * 0.55}
        strokeWidth={1.8}
      />
    </View>
  )
}
