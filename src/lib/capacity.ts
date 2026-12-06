/** Covers held over time. A booking holds its covers on [startMin, startMin + durationMin). */
export type Hold = { startMin: number; durationMin: number; partySize: number };

/** Highest number of covers held at the same moment within [from, to). */
export function peakLoad(holds: readonly Hold[], from: number, to: number): number {
  // The load only changes when a booking starts, so it peaks at `from` or at a start inside the range.
  const points = [from, ...holds.map((h) => h.startMin).filter((s) => s > from && s < to)];
  let peak = 0;
  for (const t of points) {
    let load = 0;
    for (const h of holds) if (h.startMin <= t && t < h.startMin + h.durationMin) load += h.partySize;
    peak = Math.max(peak, load);
  }
  return peak;
}

/** Would a party of `partySize` at `startMin` stay within capacity for its whole stay? */
export function fits(
  holds: readonly Hold[],
  startMin: number,
  durationMin: number,
  partySize: number,
  capacity: number,
): boolean {
  return partySize + peakLoad(holds, startMin, startMin + durationMin) <= capacity;
}
