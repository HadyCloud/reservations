import { CircleCheck, CircleX, Info, TriangleAlert } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

/**
 * Small design system for the dashboard (server-safe: no hooks). Colours are the "Bordeaux & crème" tokens
 * of globals.css: linen canvas, cream surface (sections), white field (inputs), ink, brand…
 */

export function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

export function Card({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cx("rounded-[1.25rem] border border-line bg-surface p-4 shadow-card sm:p-6", className)}
      {...props}
    />
  );
}

export function PageTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <h1 className="font-display text-[1.75rem] font-semibold leading-tight tracking-tight text-ink sm:text-3xl">
        {children}
      </h1>
      {aside}
    </div>
  );
}

const buttonStyles = {
  primary:
    "bg-brand text-on-brand shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_1px_2px_rgb(0_0_0/0.2),0_8px_18px_-10px_var(--brand)] hover:bg-brand-strong",
  accent:
    "bg-ok-strong text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_1px_2px_rgb(0_0_0/0.2)] hover:brightness-110",
  secondary:
    "border border-line bg-field text-ink shadow-[0_1px_2px_rgb(60_32_24/0.06)] hover:border-line-strong hover:bg-surface-2",
  danger: "border border-bad-line bg-field text-bad-ink hover:bg-bad-soft",
  ghost: "text-ink-2 hover:bg-surface-3",
} as const;
export type ButtonVariant = keyof typeof buttonStyles;

export function buttonClass(variant: ButtonVariant = "primary", className?: string): string {
  return cx(
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-[background-color,border-color,filter,transform] duration-150 active:translate-y-px motion-reduce:transition-none motion-reduce:active:translate-y-0",
    "disabled:cursor-progress disabled:opacity-60 [&_svg]:size-4 [&_svg]:shrink-0",
    buttonStyles[variant],
    className,
  );
}

/** Square icon-only button with the secondary look (‹ › arrows, calendar): 40 px on phones, 44 px above. */
export function iconButtonClass(className?: string): string {
  return cx(
    "inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-line bg-field text-ink shadow-[0_1px_2px_rgb(60_32_24/0.06)] transition-colors hover:border-line-strong hover:bg-surface-2 sm:size-11 [&_svg]:size-4 [&_svg]:shrink-0",
    className,
  );
}

export function Label({ className, ...props }: ComponentProps<"label">) {
  // biome-ignore lint/a11y/noLabelWithoutControl: htmlFor is passed by callers
  return <label className={cx("mb-1.5 block text-sm font-semibold text-ink", className)} {...props} />;
}

export const inputClass =
  "block w-full min-h-11 rounded-xl border border-line-strong bg-field px-3 py-2 text-[0.95rem] text-ink placeholder:text-muted shadow-[inset_0_1px_2px_rgb(34_26_30/0.05)] transition-[border-color,box-shadow] focus:border-brand focus:ring-4 focus:ring-brand/15 focus:outline-none";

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
      {hint && <p className="mt-1.5 text-xs text-muted">{hint}</p>}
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
      {hint && <p className="mt-1.5 text-xs text-muted">{hint}</p>}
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
  pending: "bg-warn-soft text-warn-ink ring-warn-line",
  confirmed: "bg-ok-soft text-ok-ink ring-ok-line",
  completed: "bg-done-soft text-done-ink ring-line",
  declined: "bg-bad-soft text-bad-ink ring-bad-line",
  cancelled: "bg-bad-soft text-bad-ink ring-bad-line",
  no_show: "bg-ink text-canvas ring-ink",
  neutral: "bg-surface-3 text-ink-2 ring-line",
  /** Special night ("Open Wings"). */
  special: "bg-gold/30 text-gold-ink ring-gold",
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
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset",
        badgeStyles[tone],
      )}
    >
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current opacity-80" />
      {children}
    </span>
  );
}

const noticeStyles = {
  info: { box: "border-line bg-surface-2 text-ink-2", Icon: Info },
  error: { box: "border-bad-line bg-bad-soft text-bad-ink", Icon: CircleX },
  ok: { box: "border-ok-line bg-ok-soft text-ok-ink", Icon: CircleCheck },
  warn: { box: "border-warn-line bg-warn-soft text-warn-ink", Icon: TriangleAlert },
} as const;

export function Notice({
  tone = "info",
  children,
}: {
  tone?: "info" | "error" | "ok" | "warn";
  children: ReactNode;
}) {
  const { box, Icon } = noticeStyles[tone];
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cx("flex gap-2.5 rounded-xl border px-3 py-2.5 text-sm", box)}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1 wrap-anywhere">{children}</div>
    </div>
  );
}
