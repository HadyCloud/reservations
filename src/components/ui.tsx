import type { ComponentProps, ReactNode } from "react";

/** Small design system for the dashboard (server-safe: no hooks). */

export function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

export function Card({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cx("rounded-2xl border border-stone-200 bg-white p-4 shadow-xs sm:p-6", className)}
      {...props}
    />
  );
}

export function PageTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <h1 className="text-2xl font-bold tracking-tight text-stone-900">{children}</h1>
      {aside}
    </div>
  );
}

const buttonStyles = {
  primary: "bg-stone-900 text-white hover:bg-stone-800",
  accent: "bg-emerald-700 text-white hover:bg-emerald-800",
  secondary: "border border-stone-300 bg-white text-stone-900 hover:bg-stone-50",
  danger: "border border-red-200 bg-white text-red-700 hover:bg-red-50",
  ghost: "text-stone-700 hover:bg-stone-100",
} as const;
export type ButtonVariant = keyof typeof buttonStyles;

export function buttonClass(variant: ButtonVariant = "primary", className?: string): string {
  return cx(
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900 disabled:cursor-progress disabled:opacity-60",
    buttonStyles[variant],
    className,
  );
}

export function Label({ className, ...props }: ComponentProps<"label">) {
  // biome-ignore lint/a11y/noLabelWithoutControl: htmlFor is passed by callers
  return <label className={cx("mb-1 block text-sm font-semibold text-stone-800", className)} {...props} />;
}

export const inputClass =
  "block w-full min-h-11 rounded-xl border border-stone-300 bg-white px-3 py-2 text-[0.95rem] text-stone-900 placeholder:text-stone-400 focus:border-stone-900 focus:outline-none focus:ring-1 focus:ring-stone-900";

export function Field({
  label,
  name,
  hint,
  className,
  ...input
}: { label: string; name: string; hint?: ReactNode } & ComponentProps<"input">) {
  return (
    <div className={className}>
      <Label htmlFor={input.id ?? name}>{label}</Label>
      <input id={input.id ?? name} name={name} className={inputClass} {...input} />
      {hint && <p className="mt-1 text-xs text-stone-500">{hint}</p>}
    </div>
  );
}

export function TextArea({
  label,
  name,
  hint,
  className,
  ...props
}: { label: string; name: string; hint?: ReactNode } & ComponentProps<"textarea">) {
  return (
    <div className={className}>
      <Label htmlFor={props.id ?? name}>{label}</Label>
      <textarea id={props.id ?? name} name={name} className={cx(inputClass, "min-h-24")} {...props} />
      {hint && <p className="mt-1 text-xs text-stone-500">{hint}</p>}
    </div>
  );
}

export function SelectField({
  label,
  name,
  children,
  className,
  ...props
}: { label: string; name: string } & ComponentProps<"select">) {
  return (
    <div className={className}>
      <Label htmlFor={props.id ?? name}>{label}</Label>
      <select id={props.id ?? name} name={name} className={inputClass} {...props}>
        {children}
      </select>
    </div>
  );
}

const badgeStyles = {
  pending: "bg-amber-100 text-amber-900 ring-amber-300",
  confirmed: "bg-emerald-100 text-emerald-900 ring-emerald-300",
  completed: "bg-stone-100 text-stone-700 ring-stone-300",
  declined: "bg-red-50 text-red-800 ring-red-200",
  cancelled: "bg-red-50 text-red-800 ring-red-200",
  no_show: "bg-stone-800 text-white ring-stone-800",
  neutral: "bg-stone-100 text-stone-700 ring-stone-200",
} as const;

export function Badge({
  tone = "neutral",
  children,
}: {
  tone?: keyof typeof badgeStyles;
  children: ReactNode;
}) {
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset",
        badgeStyles[tone],
      )}
    >
      {children}
    </span>
  );
}

export function Notice({
  tone = "info",
  children,
}: {
  tone?: "info" | "error" | "ok" | "warn";
  children: ReactNode;
}) {
  const styles = {
    info: "border-stone-200 bg-stone-50 text-stone-800",
    error: "border-red-200 bg-red-50 text-red-800",
    ok: "border-emerald-200 bg-emerald-50 text-emerald-900",
    warn: "border-amber-200 bg-amber-50 text-amber-900",
  };
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cx("rounded-xl border px-3 py-2 text-sm", styles[tone])}
    >
      {children}
    </div>
  );
}
