"use client";

import { useId, useState } from "react";
import { ActionForm, SubmitButton } from "@/components/forms";
import { inputClass } from "@/components/ui";
import type { ActionState } from "@/lib/action-state";

type Action = (prev: ActionState, data: FormData) => Promise<ActionState>;

/** Accept / decline buttons for a pending request (list rows and detail page). */
export function PendingButtons({ action, compact = false }: { action: Action; compact?: boolean }) {
  const [declining, setDeclining] = useState(false);
  const reasonId = useId();
  return (
    <ActionForm action={action} className={compact ? "w-full sm:w-auto" : "space-y-3"}>
      {declining ? (
        <div className={compact ? "flex w-full flex-col gap-2 sm:w-80" : "space-y-2"}>
          <label className="text-sm font-semibold text-stone-800" htmlFor={reasonId}>
            Message au client (facultatif)
          </label>
          <textarea
            id={reasonId}
            name="reason"
            maxLength={300}
            className={`${inputClass} min-h-20`}
            placeholder="Ex. : complet ce soir-là, nous serions ravis de vous accueillir un autre jour."
          />
          <div className="flex gap-2">
            <SubmitButton name="intent" value="decline" variant="danger" pendingLabel="…">
              Confirmer le refus
            </SubmitButton>
            <button
              type="button"
              className="text-sm text-stone-600 underline underline-offset-4"
              onClick={() => setDeclining(false)}
            >
              Annuler
            </button>
          </div>
        </div>
      ) : (
        <div className={compact ? "grid grid-cols-2 gap-2 sm:flex" : "flex flex-wrap gap-2"}>
          <SubmitButton name="intent" value="accept" variant="accent" pendingLabel="…">
            Accepter
          </SubmitButton>
          <button
            type="button"
            className="inline-flex min-h-11 items-center rounded-xl border border-red-200 bg-white px-4 text-sm font-semibold text-red-700 hover:bg-red-50"
            onClick={() => setDeclining(true)}
          >
            Refuser
          </button>
        </div>
      )}
    </ActionForm>
  );
}

/** A single status change with an optional confirmation prompt. */
export function StatusButton({
  action,
  intent,
  label,
  confirm,
  variant = "secondary",
  withReason = false,
}: {
  action: Action;
  intent: string;
  label: string;
  confirm?: string;
  variant?: "secondary" | "danger" | "primary" | "accent";
  withReason?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (withReason && !open) {
    return (
      <button
        type="button"
        className={
          variant === "danger"
            ? "inline-flex min-h-11 items-center rounded-xl border border-red-200 bg-white px-4 text-sm font-semibold text-red-700 hover:bg-red-50"
            : "inline-flex min-h-11 items-center rounded-xl border border-stone-300 bg-white px-4 text-sm font-semibold text-stone-900 hover:bg-stone-50"
        }
        onClick={() => setOpen(true)}
      >
        {label}
      </button>
    );
  }
  return (
    <ActionForm action={action} className={withReason ? "w-full space-y-2" : undefined}>
      {withReason && (
        <>
          <label className="text-sm font-semibold text-stone-800" htmlFor={`reason-${intent}`}>
            Message au client (facultatif)
          </label>
          <textarea
            id={`reason-${intent}`}
            name="reason"
            maxLength={300}
            className={`${inputClass} min-h-20`}
          />
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton name="intent" value={intent} variant={variant} confirm={confirm} pendingLabel="…">
          {withReason ? `Confirmer : ${label.toLowerCase()}` : label}
        </SubmitButton>
        {withReason && (
          <button
            type="button"
            className="text-sm text-stone-600 underline underline-offset-4"
            onClick={() => setOpen(false)}
          >
            Retour
          </button>
        )}
      </div>
    </ActionForm>
  );
}
