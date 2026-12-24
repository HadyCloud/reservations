"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import { useState } from "react";
import type { ActionState } from "@/core/action-state";
import { ActionForm, SubmitButton } from "@/core/components/forms";
import { iconButtonClass } from "@/core/components/ui";

/** The dishes of a category, moved one step at a time: works with a thumb as well as with a keyboard. */
export function OrderEditor({
  action,
  dishes,
}: {
  action: (prev: ActionState, data: FormData) => Promise<ActionState>;
  dishes: { id: string; name: string }[];
}) {
  const [order, setOrder] = useState(dishes);
  const move = (from: number, to: number) =>
    setOrder((rows) => {
      const row = rows[from];
      return row ? rows.toSpliced(from, 1).toSpliced(to, 0, row) : rows;
    });
  return (
    <ActionForm action={action} className="space-y-4">
      <ol className="divide-y divide-line overflow-hidden rounded-[1.25rem] border border-line bg-surface shadow-card">
        {order.map((dish, i) => (
          <li key={dish.id} className="flex items-center gap-2 px-3 py-2 sm:px-4">
            <input type="hidden" name="id" value={dish.id} />
            <span className="w-6 shrink-0 text-sm tabular-nums text-muted">{i + 1}</span>
            <span className="min-w-0 flex-1 font-semibold text-ink">{dish.name}</span>
            <button
              type="button"
              className={iconButtonClass("disabled:opacity-35")}
              disabled={i === 0}
              aria-label={`Monter ${dish.name}`}
              onClick={() => move(i, i - 1)}
            >
              <ArrowUp aria-hidden="true" />
            </button>
            <button
              type="button"
              className={iconButtonClass("disabled:opacity-35")}
              disabled={i === order.length - 1}
              aria-label={`Descendre ${dish.name}`}
              onClick={() => move(i, i + 1)}
            >
              <ArrowDown aria-hidden="true" />
            </button>
          </li>
        ))}
      </ol>
      <SubmitButton pendingLabel="Enregistrement…">Enregistrer l&apos;ordre</SubmitButton>
    </ActionForm>
  );
}
