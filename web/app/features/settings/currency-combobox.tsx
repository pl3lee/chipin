import {
  CURRENCY_OPTIONS,
  type CurrencyOption,
  currencyOption,
} from "@chipin/core/currencies"
import { useId, useMemo, useState } from "react"
import { Button } from "~/components/ui/button"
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
  ComboboxTrigger,
} from "~/components/ui/combobox"

export type CurrencyComboboxProps = {
  disabled?: boolean
  id?: string
  label?: string
  onChange: (code: string) => void
  searchInPopup?: boolean
  value: string
}

export function CurrencyCombobox({
  disabled,
  id,
  label = "Default currency",
  onChange,
  searchInPopup = false,
  value,
}: CurrencyComboboxProps) {
  const [open, setOpen] = useState(false)
  const valueId = useId()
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
      {searchInPopup ? (
        <ComboboxTrigger
          aria-describedby={valueId}
          aria-label={label}
          className="h-auto min-h-11 w-full justify-between whitespace-normal py-2 text-left"
          id={id}
          render={<Button variant="outline" />}
        >
          <span className="wrap-anywhere min-w-0" id={valueId}>
            {selected.code}{" "}
            {selected.label === selected.code ? null : selected.label}
          </span>
        </ComboboxTrigger>
      ) : (
        <ComboboxInput
          aria-label={label}
          className="min-h-11 w-full [&_[data-slot=input-group-button]]:min-h-11 [&_[data-slot=input-group-button]]:min-w-11 [&_[data-slot=input-group-control]]:min-h-11"
          id={id}
          placeholder="Currency"
        />
      )}
      <ComboboxContent
        aria-label={searchInPopup ? label : undefined}
        className={
          searchInPopup
            ? "w-72 min-w-0 *:data-[slot=input-group]:min-h-11"
            : "w-72"
        }
      >
        {searchInPopup ? (
          <ComboboxInput
            aria-label="Search currencies"
            className="w-auto [&_[data-slot=input-group-control]]:min-h-11"
            placeholder="Search currencies"
            showTrigger={false}
          />
        ) : null}
        <ComboboxList>
          <ComboboxEmpty>No currency found.</ComboboxEmpty>
          <ComboboxGroup>
            <ComboboxLabel>Currency</ComboboxLabel>
            <ComboboxCollection>
              {(option: CurrencyOption) => (
                <ComboboxItem
                  className="min-h-11 flex-wrap"
                  key={option.code}
                  value={option}
                >
                  <span className="font-medium font-mono">{option.code}</span>
                  <span className="wrap-anywhere min-w-0 text-muted-foreground">
                    {option.label}
                  </span>
                </ComboboxItem>
              )}
            </ComboboxCollection>
          </ComboboxGroup>
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
