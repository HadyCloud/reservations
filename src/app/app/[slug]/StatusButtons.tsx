"use client";

import { Ban, Check, RotateCcw, UserX, X } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import type { ActionState } from "@/core/action-state";
import { ActionForm, SubmitButton } from "@/core/components/forms";
import { buttonClass, inputClass } from "@/core/components/ui";

type Action = (prev: ActionState, data: FormData) => Promise<ActionState>;

const INTENT_ICONS: Record<string, ReactNode> = {
  no_show: <UserX aria-hidden="true" />,
  cancel: <Ban aria-hidden="true" />,
  arrived: <Check aria-hidden="true" />,
  restore: <RotateCcw aria-hidden="true" />,
};

/** Accept / decline buttons for a pending request (list rows and detail page). */
export function PendingButtons({ action, compact = false }: { action: Action; compact?: boolean }) {
  const [declining, setDeclining] = useState(false);
  const reasonId = useId();
  return (
    <ActionForm action={action} className={compact ? "w-full sm:w-auto" : "space-y-3"}>
      {declining ? (
        <div className={compact ? "flex w-full flex-col gap-2 sm:w-80" : "space-y-2"}>
          <label className="text-sm font-semibold text-ink" htmlFor={reasonId}>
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
              <X aria-hidden="true" />
              Confirmer le refus
            </SubmitButton>
            <button
              type="button"
              className="text-sm text-muted underline underline-offset-4"
              onClick={() => setDeclining(false)}
            >
              Annuler
            </button>
          </div>
        </div>
      ) : (
        <div className={compact ? "grid grid-cols-2 gap-2 sm:flex" : "flex flex-wrap gap-2"}>
          <SubmitButton name="intent" value="accept" variant="accent" pendingLabel="…">
            <Check aria-hidden="true" />
            Accepter
          </SubmitButton>
          <button type="button" className={buttonClass("danger")} onClick={() => setDeclining(true)}>
            <X aria-hidden="true" />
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
        className={buttonClass(variant === "danger" ? "danger" : "secondary")}
        onClick={() => setOpen(true)}
      >
        {INTENT_ICONS[intent]}
        {label}
      </button>
    );
  }
  return (
    <ActionForm action={action} className={withReason ? "w-full space-y-2" : undefined}>
      {withReason && (
        <>
          <label className="text-sm font-semibold text-ink" htmlFor={`reason-${intent}`}>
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
          {INTENT_ICONS[intent]}
          {withReason ? `Confirmer : ${label.toLowerCase()}` : label}
        </SubmitButton>
        {withReason && (
          <button
            type="button"
            className="text-sm text-muted underline underline-offset-4"
            onClick={() => setOpen(false)}
          >
            Retour
          </button>
        )}
      </div>
    </ActionForm>
  );
}
