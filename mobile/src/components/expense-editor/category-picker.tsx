import { expenseCategories } from "@chipin/core/category"
import type { CategoryBody } from "@chipin/core/generated/model"
import { Ionicons } from "@expo/vector-icons"
import { useMemo, useState } from "react"
import { Pressable, ScrollView, View } from "react-native"
import { CategoryIcon } from "@/components/category-icon"
import { AppText } from "@/components/text"
import { useTheme } from "@/theme/use-theme"

import { EditorSheet, SheetRow, SheetSearch } from "./sheet"

export const CATEGORY_TILE_SIZE = 48

export type EditorCategory = {
  id: string
  label: string
  section: string
  sectionLabel: string
}

const fallbackCategoryIds: readonly (readonly [string, string, string])[] = [
  ["dining", "Dining", "Food & drink"],
  ["groceries", "Groceries", "Food & drink"],
  ["drinks", "Drinks", "Food & drink"],
  ["coffee", "Coffee", "Food & drink"],
  ["rent", "Rent", "Home"],
  ["utilities", "Utilities", "Home"],
  ["internet", "Internet", "Home"],
  ["household", "Household", "Home"],
  ["furniture", "Furniture", "Home"],
  ["maintenance", "Maintenance", "Home"],
  ["pets", "Pets", "Home"],
  ["fuel", "Fuel", "Transport"],
  ["parking", "Parking", "Transport"],
  ["taxi", "Taxi", "Transport"],
  ["transit", "Transit", "Transport"],
  ["flights", "Flights", "Transport"],
  ["car", "Car", "Transport"],
  ["lodging", "Lodging", "Travel"],
  ["activities", "Activities", "Travel"],
  ["medical", "Medical", "Life"],
  ["insurance", "Insurance", "Life"],
  ["clothing", "Clothing", "Life"],
  ["gifts", "Gifts", "Life"],
  ["education", "Education", "Life"],
  ["childcare", "Childcare", "Life"],
  ["subscriptions", "Subscriptions", "Life"],
  ["entertainment", "Entertainment", "Entertainment"],
  ["games", "Games", "Entertainment"],
  ["sports", "Sports", "Entertainment"],
  ["music", "Music", "Entertainment"],
  ["general", "General", "Other"],
]

export const fallbackCategories: readonly EditorCategory[] = expenseCategories(
  fallbackCategoryIds.map(([id, label, sectionLabel]) => ({
    id,
    label,
    section: sectionLabel.toLowerCase().replace(/ & /, "-").replace(/ /g, "-"),
    sectionLabel,
  }))
)

export const toEditorCategories = (
  categories: readonly CategoryBody[] | null
): EditorCategory[] => {
  const usable = categories ? expenseCategories(categories) : []
  return usable.length > 0
    ? usable.map((category) => ({
        id: category.id,
        label: category.label,
        section: category.section,
        sectionLabel: category.section_label,
      }))
    : [...fallbackCategories]
}

export function CategoryPicker({
  categories,
  invalid = false,
  onChange,
  picked,
  value,
}: {
  categories: readonly EditorCategory[]
  invalid?: boolean
  onChange: (categoryId: string | null) => void
  picked: boolean
  value: string
}) {
  const { colors } = useTheme()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")

  const selected =
    categories.find((category) => category.id === value) ??
    fallbackCategories.find((category) => category.id === value) ??
    fallbackCategories.at(-1)

  const lower = query.trim().toLowerCase()
  const filtered = useMemo(
    () =>
      categories.filter(
        (category) =>
          lower === "" ||
          category.label.toLowerCase().includes(lower) ||
          category.sectionLabel.toLowerCase().includes(lower)
      ),
    [categories, lower]
  )
  const sections = useMemo(() => {
    const map = new Map<string, EditorCategory[]>()
    for (const category of filtered) {
      const list = map.get(category.sectionLabel) ?? []
      list.push(category)
      map.set(category.sectionLabel, list)
    }
    return [...map.entries()]
  }, [filtered])

  return (
    <>
      <Pressable
        accessibilityLabel={
          picked
            ? `Category: ${selected?.label ?? "General"}`
            : `Suggested category: ${selected?.label ?? "General"}`
        }
        accessibilityRole="button"
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({
          alignItems: "center",
          backgroundColor: colors.card,
          borderColor: invalid ? colors.owe : colors.fieldBorder,
          borderRadius: 10,
          borderWidth: 1,
          height: CATEGORY_TILE_SIZE,
          justifyContent: "center",
          opacity: pressed ? 0.6 : 1,
          width: CATEGORY_TILE_SIZE,
        })}
      >
        <CategoryIcon category={value} size={32} />
      </Pressable>
      <EditorSheet
        onClose={() => setOpen(false)}
        title="Category"
        visible={open}
      >
        <SheetSearch
          onChangeText={setQuery}
          placeholder="Search categories"
          value={query}
        />
        <ScrollView
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={{ gap: 14, padding: 20 }}
          keyboardShouldPersistTaps="handled"
        >
          <SheetRow
            label="Let ChipIn guess"
            meta={picked ? undefined : "auto"}
            onPress={() => {
              onChange(null)
              setOpen(false)
            }}
            right={<Ionicons color={colors.accent} name="sparkles" size={18} />}
            selected={!picked}
          />
          {sections.length === 0 ? (
            <AppText tone="muted" variant="small">
              {`No category matches \u201c${query}\u201d.`}
            </AppText>
          ) : null}
          {sections.map(([sectionLabel, items]) => (
            <View key={sectionLabel} style={{ gap: 8 }}>
              <AppText tone="muted" variant="caption">
                {sectionLabel}
              </AppText>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {items.map((category) => (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{
                      selected: picked && category.id === value,
                    }}
                    key={category.id}
                    onPress={() => {
                      onChange(category.id)
                      setOpen(false)
                    }}
                    style={({ pressed }) => ({
                      alignItems: "center",
                      backgroundColor:
                        picked && category.id === value
                          ? colors.accentSoft
                          : colors.card,
                      borderColor: colors.border,
                      borderRadius: 10,
                      borderWidth: 1,
                      flexDirection: "row",
                      gap: 8,
                      minHeight: 44,
                      opacity: pressed ? 0.6 : 1,
                      paddingHorizontal: 8,
                      width: "48%",
                    })}
                  >
                    <CategoryIcon category={category.id} size={26} />
                    <AppText
                      numberOfLines={1}
                      style={{ flex: 1 }}
                      variant="small"
                    >
                      {category.label}
                    </AppText>
                  </Pressable>
                ))}
              </View>
            </View>
          ))}
        </ScrollView>
      </EditorSheet>
    </>
  )
}
