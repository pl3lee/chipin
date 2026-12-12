import {
  CURRENCY_OPTIONS,
  type CurrencyOption,
  currencyOption,
} from "@chipin/core/currencies"
import { useMemo, useState } from "react"
import {
  Combobox,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
} from "~/components/ui/combobox"

export type CurrencyComboboxProps = {
  disabled?: boolean
  label?: string
  onChange: (code: string) => void
  value: string
}

export function CurrencyCombobox({
  disabled,
  label = "Default currency",
  onChange,
  value,
}: CurrencyComboboxProps) {
  const [open, setOpen] = useState(false)
  const selected = useMemo(() => currencyOption(value), [value])

  return (
    <Combobox<CurrencyOption>
      disabled={disabled}
      isItemEqualToValue={(item, current) => item.code === current.code}
      itemToStringLabel={(option) => `${option.code} ${option.label}`}
      itemToStringValue={(option) => option.code}
      items={CURRENCY_OPTIONS}
      onOpenChange={setOpen}
      onValueChange={(option) => {
        if (option) {
          setOpen(false)
          onChange(option.code)
        }
      }}
      open={open}
      value={selected}
    >
      <ComboboxInput
        aria-label={label}
        className="w-full"
        placeholder="Currency"
        showClear={false}
      />
      <ComboboxContent className="w-72">
        <ComboboxList>
          <ComboboxEmpty>No currency found.</ComboboxEmpty>
          <ComboboxGroup>
            <ComboboxLabel>Currency</ComboboxLabel>
            <ComboboxCollection>
              {(option: CurrencyOption) => (
                <ComboboxItem key={option.code} value={option}>
                  <span className="font-medium font-mono">{option.code}</span>
                  <span className="text-muted-foreground">{option.label}</span>
                </ComboboxItem>
              )}
            </ComboboxCollection>
          </ComboboxGroup>
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
