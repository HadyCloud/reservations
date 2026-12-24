export const STATUSES = ["pending", "confirmed", "declined", "cancelled", "no_show"] as const;
export type Status = (typeof STATUSES)[number];
/** "completed" is derived: a confirmed booking whose end time has passed. */
export type DisplayStatus = Status | "completed";

/** Statuses that hold covers (count against capacity). */
export const HOLDING: readonly Status[] = ["pending", "confirmed"];

export const FILTERS = ["all", "pending", "upcoming", "completed", "cancelled"] as const;
export type Filter = (typeof FILTERS)[number];

export const FILTER_LABELS: Record<Filter, string> = {
  all: "Tout",
  pending: "En attente",
  upcoming: "À venir",
  completed: "Terminées",
  cancelled: "Annulées",
};

export const STATUS_LABELS: Record<DisplayStatus, string> = {
  pending: "En attente",
  confirmed: "Confirmée",
  completed: "Terminée",
  declined: "Refusée",
  cancelled: "Annulée",
  no_show: "No-show",
};

type Timed = { status: Status; date: string; start_min: number; duration_min: number };
type Now = { date: string; minutes: number };

export function hasEnded(r: Timed, now: Now): boolean {
  return r.date < now.date || (r.date === now.date && r.start_min + r.duration_min <= now.minutes);
}

export function displayStatus(r: Timed, now: Now): DisplayStatus {
  return r.status === "confirmed" && hasEnded(r, now) ? "completed" : r.status;
}

/** SQL condition (alias `r`) for a filter tab. Parameters are positional (`?`). */
export function filterCondition(filter: Filter, now: Now): { sql: string; params: (string | number)[] } {
  const ended = "(r.date < ? OR (r.date = ? AND r.start_min + r.duration_min <= ?))";
  const endedParams = [now.date, now.date, now.minutes];
  switch (filter) {
    case "pending":
      return { sql: "r.status = 'pending'", params: [] };
    case "upcoming":
      return { sql: `r.status IN ('pending','confirmed') AND NOT ${ended}`, params: endedParams };
    case "completed":
      return { sql: `(r.status = 'no_show' OR (r.status = 'confirmed' AND ${ended}))`, params: endedParams };
    case "cancelled":
      return { sql: "r.status IN ('cancelled','declined')", params: [] };
    default:
      return { sql: "1 = 1", params: [] };
  }
}

export function isFilter(value: string | undefined): value is Filter {
  return FILTERS.includes(value as Filter);
}

/** Same rules as filterCondition, for rows already loaded (one day). */
export function matchesFilter(r: Timed, filter: Filter, now: Now): boolean {
  const ended = hasEnded(r, now);
  switch (filter) {
    case "pending":
      return r.status === "pending";
    case "upcoming":
      return (r.status === "pending" || r.status === "confirmed") && !ended;
    case "completed":
      return r.status === "no_show" || (r.status === "confirmed" && ended);
    case "cancelled":
      return r.status === "cancelled" || r.status === "declined";
    default:
      return true;
  }
}
