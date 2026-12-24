"use client";

import { createContext, type ReactNode, startTransition, useActionState, useContext, useState } from "react";
import { useFormStatus } from "react-dom";
import type { ActionState } from "../action-state";
import { type ButtonVariant, buttonClass, inputClass, Notice } from "./ui";

const PendingContext = createContext(false);

/**
 * Form bound to a server action. Submits without React's automatic reset, so what the user typed
 * stays in place when the server returns an error.
 */
export function ActionForm({
  action,
  children,
  className,
}: {
  action: (prev: ActionState, data: FormData) => Promise<ActionState>;
  children: ReactNode;
  className?: string;
}) {
  const [state, dispatch, pending] = useActionState(action, { status: "idle" } as ActionState);
  return (
    <form
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
        const data = new FormData(e.currentTarget, submitter);
        startTransition(() => dispatch(data));
      }}
    >
      <PendingContext.Provider value={pending}>
        {children}
        {state.status === "error" && (
          <div className="mt-3">
            <Notice tone="error">{state.message}</Notice>
          </div>
        )}
        {state.status === "ok" && (
          <div className="mt-3 space-y-2">
            <Notice tone="ok">{state.message}</Notice>
            {state.link && <CopyBox value={state.link} />}
          </div>
        )}
      </PendingContext.Provider>
    </form>
  );
}

export function SubmitButton({
  children,
  pendingLabel,
  variant = "primary",
  className,
  name,
  value,
  confirm,
  disabled = false,
}: {
  children: ReactNode;
  pendingLabel?: string;
  variant?: ButtonVariant;
  className?: string;
  name?: string;
  value?: string;
  confirm?: string;
  disabled?: boolean;
}) {
  const status = useFormStatus();
  const inActionForm = useContext(PendingContext);
  const pending = status.pending || inActionForm;
  return (
    <button
      type="submit"
      name={name}
      value={value}
      disabled={pending || disabled}
      className={buttonClass(variant, className)}
      onClick={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {pending && pendingLabel ? pendingLabel : children}
    </button>
  );
}

/** Read-only value with a copy button (links to send by hand). */
export function CopyBox({ value, label = "Copier" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex gap-2">
      <input
        readOnly
        value={value}
        aria-label="Lien"
        className={inputClass}
        onFocus={(e) => e.currentTarget.select()}
      />
      <button
        type="button"
        className={buttonClass("secondary", "shrink-0")}
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1800);
        }}
      >
        {copied ? "Copié ✓" : label}
      </button>
    </div>
  );
}
