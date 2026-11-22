"use client";

import { useState } from "react";
import type { UserDTO } from "@chipin/contracts";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { NOTIFICATION_OPTIONS } from "./options";
import { useProfileSave } from "./use-profile-save";

export function NotificationsPanel({ user }: { user: UserDTO }) {
  const { save, pending, error } = useProfileSave();
  const [prefs, setPrefs] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const option of NOTIFICATION_OPTIONS) initial[option.key] = user.notificationPrefs?.[option.key] ?? true;
    return initial;
  });

  return (
    <Card className="p-5">
      <h2 className="text-[0.95rem] font-semibold">Notifications</h2>
      <p className="text-[0.75rem] text-muted">
        In-app notifications follow these switches. Email digests use the same preferences.
      </p>

      <ul className="mt-4 divide-y divide-line">
        {NOTIFICATION_OPTIONS.map((option) => {
          const checked = prefs[option.key] ?? true;
          return (
            <li key={option.key} className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0">
                <label htmlFor={`notify-${option.key}`} className="text-[0.875rem] font-medium">{option.label}</label>
                <p className="text-[0.75rem] text-muted">{option.description}</p>
              </div>
              <Switch
                id={`notify-${option.key}`}
                checked={checked}
                disabled={pending}
                onCheckedChange={async (next) => {
                  setPrefs((current) => ({ ...current, [option.key]: next }));
                  const result = await save({ notificationPrefs: { [option.key]: next } }, next ? `${option.label} on` : `${option.label} off`);
                  if (!result) setPrefs((current) => ({ ...current, [option.key]: !next }));
                }}
              />
            </li>
          );
        })}
      </ul>

      {error ? <p className="mt-3 rounded-lg bg-coral-soft px-3 py-2 text-[0.75rem] text-coral">{error}</p> : null}
      <p className="mt-3 text-[0.6875rem] text-muted">
        Transactional email (password reset, verification) is always sent.
      </p>
    </Card>
  );
}
