"use client";

import { useState } from "react";
import type { UserDTO } from "@chipin/contracts";
import { Check, Mail } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Avatar } from "@/components/ui/avatar";
import { AVATAR_COLORS, CURRENCIES, LOCALES, TIMEZONES } from "./options";
import { useProfileSave } from "./use-profile-save";
import { cn } from "@/lib/utils";

export function ProfilePanel({ user }: { user: UserDTO }) {
  const { save, pending, error } = useProfileSave();
  const [name, setName] = useState(user.name);
  const [avatarColor, setAvatarColor] = useState(user.avatarColor);
  const [currency, setCurrency] = useState(user.defaultCurrency);
  const [locale, setLocale] = useState(user.locale);
  const [timezone, setTimezone] = useState(user.timezone);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  const dirty =
    name.trim() !== user.name ||
    avatarColor !== user.avatarColor ||
    currency !== user.defaultCurrency ||
    locale !== user.locale ||
    timezone !== user.timezone;

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[0.95rem] font-semibold">Profile</h2>
          <p className="text-[0.75rem] text-muted">How you appear to everyone you split with.</p>
        </div>
        <Badge tone={user.emailVerified ? "green" : "amber"}>{user.emailVerified ? "email verified" : "verify email"}</Badge>
      </div>

      <div className="mt-5 flex items-center gap-3 rounded-xl border border-line bg-paper/50 p-3">
        <Avatar name={name || user.name} color={avatarColor} src={user.avatarUrl} size={44} />
        <div className="min-w-0">
          <p className="truncate text-[0.875rem] font-medium">{name || "Your name"}</p>
          <p className="flex items-center gap-1 truncate text-[0.75rem] text-muted">
            <Mail className="size-3" /> {user.email}
          </p>
        </div>
      </div>

      <div className="mt-4 space-y-3">
        <Field>
          <Label htmlFor="profile-name">Name</Label>
          <Input id="profile-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required />
        </Field>

        <fieldset>
          <legend className="mb-1.5 text-[0.8125rem] font-medium text-ink-soft">Avatar colour</legend>
          <div className="flex flex-wrap gap-2">
            {Array.from(new Set([user.avatarColor, ...AVATAR_COLORS])).map((color) => (
              <button
                key={color}
                type="button"
                onClick={() => setAvatarColor(color)}
                aria-label={`Use avatar colour ${color}`}
                aria-pressed={avatarColor === color}
                className={cn(
                  "flex size-8 items-center justify-center rounded-full transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-card",
                  avatarColor === color ? "ring-2 ring-ink ring-offset-2 ring-offset-card" : "hover:scale-105",
                )}
                style={{ backgroundColor: color }}
              >
                {avatarColor === color ? <Check className="size-3.5 text-white" /> : null}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field>
            <Label htmlFor="profile-currency">Default currency</Label>
            <Select value={currency} onValueChange={setCurrency}>
              <SelectTrigger id="profile-currency"><SelectValue /></SelectTrigger>
              <SelectContent>
                {Array.from(new Set([currency, ...CURRENCIES])).map((code) => (
                  <SelectItem key={code} value={code}>{code}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <Label htmlFor="profile-locale">Locale</Label>
            <Select value={locale} onValueChange={setLocale}>
              <SelectTrigger id="profile-locale"><SelectValue /></SelectTrigger>
              <SelectContent>
                {LOCALES.map((option) => (
                  <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <Label htmlFor="profile-timezone">Timezone</Label>
            <Select value={timezone} onValueChange={setTimezone}>
              <SelectTrigger id="profile-timezone"><SelectValue /></SelectTrigger>
              <SelectContent>
                {Array.from(new Set([timezone, ...TIMEZONES])).map((zone) => (
                  <SelectItem key={zone} value={zone}>{zone}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>

        {error ? <p className="rounded-lg bg-coral-soft px-3 py-2 text-[0.75rem] text-coral">{error}</p> : null}

        <div className="flex items-center justify-between gap-3 pt-1">
          <p className="text-[0.6875rem] text-muted">
            {savedAt ? `Saved ${savedAt}` : "Currency and locale drive every amount and date in the app."}
          </p>
          <Button
            size="sm"
            loading={pending}
            disabled={!dirty || !name.trim()}
            onClick={async () => {
              const result = await save(
                { name: name.trim(), avatarColor, defaultCurrency: currency, locale, timezone },
                "Profile updated",
              );
              if (result) setSavedAt(new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }));
            }}
          >
            Save profile
          </Button>
        </div>
      </div>
    </Card>
  );
}
