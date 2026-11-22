"use client";

import { useState } from "react";
import type { UserDTO } from "@chipin/contracts";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SPLIT_METHODS } from "./options";
import { useProfileSave } from "./use-profile-save";

export function PreferencesPanel({ user }: { user: UserDTO }) {
  const { save, pending, error } = useProfileSave();
  const [simplify, setSimplify] = useState(user.simplifyDebts);
  const [splitMethod, setSplitMethod] = useState(user.defaultSplitMethod);

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <h2 className="text-[0.95rem] font-semibold">Balances</h2>
        <p className="text-[0.75rem] text-muted">Defaults for new groups and the settle-up view.</p>

        <div className="mt-4 flex items-start justify-between gap-4 rounded-xl border border-line bg-paper/50 p-3">
          <div>
            <label htmlFor="pref-simplify" className="text-[0.875rem] font-medium">Simplify debts</label>
            <p className="text-[0.75rem] text-muted">
              Collapse the transfer graph so fewer payments settle everyone. New groups inherit this.
            </p>
          </div>
          <Switch
            id="pref-simplify"
            checked={simplify}
            disabled={pending}
            onCheckedChange={async (checked) => {
              setSimplify(checked);
              const result = await save({ simplifyDebts: checked }, checked ? "Debts will be simplified" : "Debts will be tracked exactly");
              if (!result) setSimplify(!checked);
            }}
          />
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="text-[0.95rem] font-semibold">Default split method</h2>
        <p className="text-[0.75rem] text-muted">What the expense form opens with next time.</p>
        <div className="mt-3 max-w-sm">
          <Select
            value={splitMethod}
            onValueChange={async (value) => {
              const previous = splitMethod;
              setSplitMethod(value as UserDTO["defaultSplitMethod"]);
              const result = await save({ defaultSplitMethod: value as UserDTO["defaultSplitMethod"] }, "Default split updated");
              if (!result) setSplitMethod(previous);
            }}
          >
            <SelectTrigger aria-label="Default split method"><SelectValue /></SelectTrigger>
            <SelectContent>
              {SPLIT_METHODS.map((method) => (
                <SelectItem key={method.value} value={method.value}>{method.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="mt-1.5 text-[0.6875rem] text-muted">
            {SPLIT_METHODS.find((method) => method.value === splitMethod)?.hint}
          </p>
        </div>
      </Card>

      {error ? <p className="rounded-lg bg-coral-soft px-3 py-2 text-[0.75rem] text-coral">{error}</p> : null}
    </div>
  );
}
