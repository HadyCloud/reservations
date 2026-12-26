"use client";

import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { strings } from "@/lib/i18n";
import { openingHoursLine, periodOf } from "@/lib/slots";
import { formatDate, formatTime, toMinutes } from "@/lib/time";
import type { Lang } from "@/lib/validation";

type Slot = { time: string; service: number; available: boolean };
type Availability = {
  date: string;
  windows: { open: string; close: string }[];
  /** A special night that day (regular mode: its hours are not offered). */
  specialDay?: boolean;
  slots: Slot[];
};
/** The restaurant's special-night button ("Open Wings"), once the admin turns it on (dates may be empty). */
type Special = { label: string; description: string; hours: string; dates: string[] };
type Mode = "regular" | "special";
type Field = "name" | "phone" | "email" | "date" | "time" | "partySize" | "note";

type Props = {
  slug: string;
  lang: Lang;
  embed: boolean;
  restaurant: {
    name: string;
    phone: string | null;
    email: string;
    maxPartyOnline: number;
    lastSlotBeforeCloseMin: number;
    /** The restaurant sends the day-after thank-you email (privacy note says so). */
    thankYou: boolean;
  };
  today: string;
  /** First day that still has bookable times (today, or the next open day late in the evening). */
  initialDate: string;
  maxDate: string;
  siteKey: string | null;
  special: Special | null;
};

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id?: string) => void;
      remove: (id?: string) => void;
    };
  }
}

const TURNSTILE_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

/** Tells the embedding page (embed.js) how tall the form is, so the iframe never scrolls. */
/**
 * Tells the host page how tall the form is, so the iframe fits it exactly. Measures the form's own
 * box: the document's scrollHeight never drops below the iframe's height, so the iframe could only grow.
 */
function useParentHeight(enabled: boolean) {
  useEffect(() => {
    if (!enabled || window.parent === window) return;
    const root = document.querySelector<HTMLElement>("[data-resa-root]") ?? document.body;
    let last = 0;
    const post = () => {
      const height = Math.ceil(root.getBoundingClientRect().height);
      if (height === last) return;
      last = height;
      window.parent.postMessage({ type: "resa:height", height }, "*");
    };
    const ro = new ResizeObserver(post);
    ro.observe(root);
    post();
    return () => ro.disconnect();
  }, [enabled]);
}

/** Label of a mandatory field: an asterisk (read out by "required", so hidden from screen readers). */
function Required() {
  return (
    <span aria-hidden="true" className="ms-0.5">
      *
    </span>
  );
}

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);

export function BookingForm({
  slug,
  lang,
  embed,
  restaurant,
  today,
  initialDate,
  maxDate,
  siteKey,
  special,
}: Props) {
  const s = strings(lang);
  const id = useId();
  const [mode, setMode] = useState<Mode>("regular");
  const isSpecial = mode === "special" && special !== null;
  /** The special button is on but no night is scheduled yet. */
  const noSpecialDates = isSpecial && special.dates.length === 0;
  const [date, setDate] = useState(initialDate);
  const [party, setParty] = useState("2");
  const [time, setTime] = useState("");
  const [avail, setAvail] = useState<Availability | null>(null);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [formError, setFormError] = useState("");
  const [sending, setSending] = useState(false);
  // Set once the booking went through: confirmed at once or a request, and whether an email is on its way.
  const [sent, setSent] = useState<{ email: string; confirmed: boolean; emailed: boolean } | null>(null);
  const isSent = sent !== null;
  const [token, setToken] = useState("");
  const captchaRef = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  useParentHeight(embed);
  // Date and party size are controlled: a choice made before hydration would be silently reset by React,
  // so they stay disabled until the form is live (a fraction of a second, longer on slow phones). So does the
  // button: sent by the browser itself, the booking would be lost.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  const isGroup = party === "more";
  const partySize = Number(party);

  const load = useCallback(async () => {
    if (!date || isGroup || noSpecialDates) return;
    setLoading(true);
    try {
      const res = await fetch(
        `/api/r/${slug}/availability?date=${date}&party=${partySize}${isSpecial ? "&special=1" : ""}`,
        { cache: "no-store" },
      );
      const data = (await res.json()) as Availability;
      setAvail(res.ok ? data : null);
      setTime((t) => (data.slots?.some((x) => x.time === t && x.available) ? t : ""));
    } catch {
      setAvail(null);
      setFormError(s.errors.network);
    } finally {
      setLoading(false);
    }
  }, [date, isGroup, partySize, slug, isSpecial, noSpecialDates, s.errors.network]);

  // Special night: only its dates can be picked (the first one by default).
  function switchMode(next: Mode) {
    setMode(next);
    setTime("");
    if (next === "special" && special && !special.dates.includes(date)) setDate(special.dates[0] ?? date);
  }

  useEffect(() => {
    void load();
  }, [load]);

  // Turnstile (anti-bot), rendered explicitly once the script is there.
  useEffect(() => {
    if (!siteKey || isSent) return;
    const render = () => {
      if (!captchaRef.current || !window.turnstile || widgetId.current) return;
      widgetId.current = window.turnstile.render(captchaRef.current, {
        sitekey: siteKey,
        language: lang,
        appearance: "interaction-only",
        callback: (t: string) => setToken(t),
        "expired-callback": () => setToken(""),
        "error-callback": () => setToken(""),
      });
    };
    if (window.turnstile) render();
    else {
      let script = document.querySelector<HTMLScriptElement>(`script[src="${TURNSTILE_SRC}"]`);
      if (!script) {
        script = document.createElement("script");
        script.src = TURNSTILE_SRC;
        script.async = true;
        document.head.appendChild(script);
      }
      script.addEventListener("load", render);
    }
    return () => {
      if (widgetId.current) window.turnstile?.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [siteKey, lang, isSent]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const value = (k: string) => String(form.get(k) ?? "").trim();
    const next: Partial<Record<Field, string>> = {};
    for (const k of ["name", "email"] as const) if (!value(k)) next[k] = s.errors.required;
    if (value("email") && !/^\S+@\S+\.\S+$/.test(value("email"))) next.email = s.errors.email;
    if (!time) next.time = s.errors.required;
    setErrors(next);
    setFormError("");
    if (Object.keys(next).length) {
      setFormError(s.errors.invalid);
      return;
    }
    setSending(true);
    try {
      const res = await fetch(`/api/r/${slug}/reservations`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: value("name"),
          phone: value("phone"),
          email: value("email"),
          note: value("note"),
          company: value("company"),
          date,
          time,
          partySize,
          lang,
          turnstileToken: token,
          special: isSpecial,
        }),
      });
      if (res.ok) {
        const done = (await res.json().catch(() => ({}))) as { status?: string; emailed?: boolean };
        setSent({
          email: value("email"),
          confirmed: done.status === "confirmed",
          emailed: done.emailed !== false && Boolean(value("email")),
        });
        window.parent?.postMessage({ type: "resa:sent" }, "*");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string; fields?: string[] };
      if (data.error === "invalid") {
        const fieldErrors: Partial<Record<Field, string>> = {};
        for (const f of data.fields ?? []) {
          fieldErrors[f as Field] =
            f === "phone" ? s.errors.phone : f === "email" ? s.errors.email : s.errors.required;
        }
        setErrors(fieldErrors);
        setFormError(s.errors.invalid);
      } else if (data.error === "full" || data.error === "slot") {
        setFormError(data.error === "full" ? s.errors.full : s.errors.slot);
        void load();
      } else if (data.error === "captcha") {
        setFormError(s.errors.captcha);
      } else if (data.error === "rate") {
        setFormError(s.errors.rate);
      } else {
        setFormError(s.errors.server);
      }
      if (widgetId.current) window.turnstile?.reset(widgetId.current);
      setToken("");
    } catch {
      setFormError(s.errors.network);
    } finally {
      setSending(false);
    }
  }

  if (sent !== null) {
    const doneText = sent.confirmed
      ? sent.emailed
        ? s.confirmedText(sent.email)
        : s.confirmedNoEmail
      : sent.emailed
        ? s.successText(sent.email)
        : s.successNoEmail;
    return (
      <div className="py-6 text-center" role="status">
        <div
          className="mx-auto mb-4 grid size-12 place-items-center rounded-full text-2xl"
          style={{ background: "var(--resa-soft)", color: "var(--resa-accent)" }}
          aria-hidden="true"
        >
          ✓
        </div>
        <h2 className="text-xl font-bold">{sent.confirmed ? s.confirmedTitle : s.successTitle}</h2>
        <p className="mx-auto mt-2 max-w-sm" style={{ color: "var(--resa-muted)" }}>
          {doneText}
        </p>
        <button
          type="button"
          className="mt-6 underline underline-offset-4"
          onClick={() => {
            setSent(null);
            setTime("");
            void load();
          }}
        >
          {s.another}
        </button>
      </div>
    );
  }

  const windows = avail?.windows ?? [];
  // Only the times that can still be booked, under "Midi" and "Soir": how the restaurant splits its
  // services is its own business, customers never see "Service 1, 2…". A special night has its own group.
  const periods = isSpecial
    ? [{ label: special.label, slots: (avail?.slots ?? []).filter((x) => x.available) }]
    : (["lunch", "dinner"] as const).map((period) => ({
        label: period === "lunch" ? s.lunch : s.dinner,
        slots: (avail?.slots ?? []).filter((x) => x.available && periodOf(toMinutes(x.time)) === period),
      }));
  const hasSlots = periods.some((p) => p.slots.length > 0);
  // One span per period too: "Soir : 19h–23h", never the services' own split.
  const hoursLine = isSpecial
    ? s.hoursLine([`${special.label} : ${special.hours}`], restaurant.lastSlotBeforeCloseMin)
    : windows.length
      ? openingHoursLine(windows, lang, restaurant.lastSlotBeforeCloseMin)
      : "";
  // Regular booking on a special night's date: its hours are kept for the special night.
  const specialHint = !isSpecial && special && avail?.specialDay ? s.specialHint(special.label) : null;
  // One short line under the date / guests / time row explains why no time can be picked.
  const timeStatus = !date
    ? s.pickDate
    : loading && !avail
      ? s.loading
      : avail && windows.length === 0
        ? s.closedDay
        : avail && !hasSlots
          ? s.noSlot
          : null;
  const timeDescribedBy =
    [
      timeStatus && `${id}-time-status`,
      specialHint && `${id}-special-hint`,
      hoursLine && `${id}-hours`,
      errors.time && `${id}-time-err`,
    ]
      .filter(Boolean)
      .join(" ") || undefined;
  const contact = restaurant.phone ?? restaurant.email;
  const err = (f: Field) =>
    errors[f] ? (
      <p id={`${id}-${f}-err`} className="resa-error">
        {errors[f]}
      </p>
    ) : null;
  const aria = (f: Field) => ({
    "aria-invalid": errors[f] ? true : undefined,
    "aria-describedby": errors[f] ? `${id}-${f}-err` : undefined,
  });

  return (
    // method: should the browser ever send the form itself, the customer's details stay out of the address.
    <form method="post" onSubmit={submit} noValidate className="space-y-5">
      {!embed && <h1 className="text-2xl font-bold">{s.title}</h1>}

      {special && (
        <fieldset>
          <legend className="sr-only">{s.modeLegend}</legend>
          <div className="resa-segment">
            {(["regular", "special"] as const).map((m) => (
              <label key={m} className={`resa-seg${mode === m ? " is-on" : ""}`}>
                <input
                  type="radio"
                  name="mode"
                  value={m}
                  className="sr-only"
                  checked={mode === m}
                  disabled={!ready}
                  onChange={() => switchMode(m)}
                />
                {m === "regular" ? s.modeRegular : special.label}
              </label>
            ))}
          </div>
          {isSpecial && special.description && (
            <p className="mt-2 text-[0.9rem]" style={{ color: "var(--resa-muted)" }}>
              {special.description}
            </p>
          )}
        </fieldset>
      )}

      {noSpecialDates ? (
        <p
          role="status"
          className="rounded-[var(--resa-radius)] border px-4 py-3 text-[0.95rem] font-semibold"
          style={{ borderColor: "var(--resa-line)" }}
        >
          {s.specialNoDates(special.label)}
        </p>
      ) : (
        <>
          <div
            className={`grid grid-cols-2 gap-x-3 gap-y-4 sm:gap-4 ${isGroup ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}
          >
            <div className="col-span-2 sm:col-span-1">
              <label className="resa-label" htmlFor={`${id}-date`}>
                {s.date}
                <Required />
              </label>
              {isSpecial ? (
                <select
                  id={`${id}-date`}
                  className="resa-input"
                  required
                  value={date}
                  disabled={!ready}
                  onChange={(e) => setDate(e.target.value)}
                >
                  {special.dates.map((d) => (
                    <option key={d} value={d}>
                      {capitalize(formatDate(d, lang, { year: undefined }))}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id={`${id}-date`}
                  className="resa-input"
                  type="date"
                  required
                  min={today}
                  max={maxDate}
                  value={date}
                  disabled={!ready}
                  onChange={(e) => setDate(e.target.value)}
                />
              )}
            </div>
            <div className={isGroup ? "col-span-2 sm:col-span-1" : "min-w-0"}>
              <label className="resa-label" htmlFor={`${id}-party`}>
                {s.party}
                <Required />
              </label>
              <select
                id={`${id}-party`}
                className="resa-input"
                required
                value={party}
                disabled={!ready}
                onChange={(e) => setParty(e.target.value)}
              >
                {Array.from({ length: restaurant.maxPartyOnline }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n} {n > 1 ? s.people : s.person}
                  </option>
                ))}
                <option value="more">{s.moreThan(restaurant.maxPartyOnline)}</option>
              </select>
            </div>
            {!isGroup && (
              <div className="min-w-0">
                <label className="resa-label" htmlFor={`${id}-time`}>
                  {s.time}
                  <Required />
                </label>
                <select
                  id={`${id}-time`}
                  name="time"
                  className={`resa-input ${loading ? "opacity-60" : ""}`}
                  required
                  value={time}
                  disabled={!ready || !hasSlots}
                  aria-busy={loading}
                  aria-invalid={errors.time ? true : undefined}
                  aria-describedby={timeDescribedBy}
                  onChange={(e) => setTime(e.target.value)}
                >
                  <option value="" disabled>
                    {s.chooseTime}
                  </option>
                  {periods.map((group) =>
                    group.slots.length ? (
                      <optgroup key={group.label} label={group.label}>
                        {group.slots.map((slot) => (
                          <option key={slot.time} value={slot.time}>
                            {formatTime(slot.time, lang)}
                          </option>
                        ))}
                      </optgroup>
                    ) : null,
                  )}
                </select>
              </div>
            )}
          </div>

          {isGroup ? (
            <p className="rounded-lg p-4 text-[0.95rem]" style={{ background: "var(--resa-soft)" }}>
              {s.group(restaurant.maxPartyOnline)}{" "}
              <a
                className="font-semibold underline underline-offset-4"
                dir="ltr"
                href={restaurant.phone ? `tel:${restaurant.phone}` : `mailto:${restaurant.email}`}
              >
                {contact}
              </a>
            </p>
          ) : (
            <>
              {(timeStatus || specialHint || hoursLine || errors.time) && (
                <div
                  className={`-mt-2 space-y-1 ${timeStatus || specialHint || errors.time ? "" : "max-sm:hidden"}`}
                >
                  {timeStatus && (
                    <p id={`${id}-time-status`} className="text-[0.9rem]">
                      {timeStatus}
                    </p>
                  )}
                  {specialHint && (
                    <p id={`${id}-special-hint`} className="text-[0.9rem] font-semibold">
                      {specialHint}
                    </p>
                  )}
                  {hoursLine && (
                    <p
                      id={`${id}-hours`}
                      className="text-[0.8125rem] max-sm:hidden"
                      style={{ color: "var(--resa-muted)" }}
                    >
                      {hoursLine}
                    </p>
                  )}
                  {err("time")}
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="resa-label" htmlFor={`${id}-name`}>
                    {s.name}
                    <Required />
                  </label>
                  <input
                    id={`${id}-name`}
                    name="name"
                    className="resa-input"
                    autoComplete="name"
                    required
                    maxLength={100}
                    {...aria("name")}
                  />
                  {err("name")}
                </div>
                <div>
                  <label className="resa-label" htmlFor={`${id}-email`}>
                    {s.email}
                    <Required />
                  </label>
                  <input
                    id={`${id}-email`}
                    name="email"
                    className="resa-input"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    dir="ltr"
                    required
                    maxLength={120}
                    {...aria("email")}
                  />
                  {err("email")}
                </div>
                <div className="max-sm:hidden">
                  <label className="resa-label" htmlFor={`${id}-phone`}>
                    {s.phone}
                  </label>
                  <input
                    id={`${id}-phone`}
                    name="phone"
                    className="resa-input"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    dir="ltr"
                    maxLength={30}
                    {...aria("phone")}
                  />
                  {err("phone")}
                </div>
                <div>
                  <label className="resa-label" htmlFor={`${id}-note`}>
                    {s.note}
                  </label>
                  <textarea
                    id={`${id}-note`}
                    name="note"
                    className="resa-input min-h-[4.5rem]"
                    rows={2}
                    maxLength={500}
                    placeholder={s.notePlaceholder}
                  />
                </div>
              </div>

              {/* Honeypot: hidden from people and screen readers, bots tend to fill it. */}
              <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
                <label>
                  Company
                  <input name="company" tabIndex={-1} autoComplete="off" />
                </label>
              </div>

              {siteKey && <div ref={captchaRef} />}

              {formError && (
                <p role="alert" className="resa-error text-[0.9rem]">
                  {formError}
                </p>
              )}

              <p className="text-[0.8125rem] max-sm:hidden" style={{ color: "var(--resa-muted)" }}>
                {s.requiredNote}
              </p>

              <button type="submit" className="resa-btn" disabled={sending || !ready}>
                {sending ? s.sending : s.submit}
              </button>
              <p className="text-[0.75rem] leading-relaxed" style={{ color: "var(--resa-muted)" }}>
                {restaurant.thankYou ? s.privacyThanks : s.privacy}
              </p>
            </>
          )}
        </>
      )}
    </form>
  );
}
