import { fits, peakLoad } from "@/modules/reservations/capacity";

const h = (time: string, partySize: number, durationMin = 90) => {
  const [hh = "0", mm = "0"] = time.split(":");
  return { startMin: Number(hh) * 60 + Number(mm), durationMin, partySize };
};
const at = (time: string) => {
  const [hh = "0", mm = "0"] = time.split(":");
  return Number(hh) * 60 + Number(mm);
};

describe("capacity (80 covers, tables held 1h30)", () => {
  it("counts covers that overlap in time only", () => {
    const holds = [h("19:00", 40), h("20:30", 40)];
    // 19:00 group leaves at 20:30, exactly when the next one sits down.
    expect(peakLoad(holds, at("19:00"), at("22:00"))).toBe(40);
    expect(peakLoad(holds, at("20:00"), at("21:30"))).toBe(40);
    // A 20:00 group overlaps both.
    expect(peakLoad([...holds, h("20:00", 5)], at("19:00"), at("22:00"))).toBe(45);
  });

  it("a booking fits only if the peak over its whole stay leaves room", () => {
    const holds = [h("19:00", 50), h("20:00", 20)];
    // 20:00 → 21:30: peak = 50 (until 20:30) + 20 = 70, room for 10.
    expect(fits(holds, at("20:00"), 90, 10, 80)).toBe(true);
    expect(fits(holds, at("20:00"), 90, 11, 80)).toBe(false);
    // 19:30 → 21:00 also meets the 20:00 group: 50 + 20 + 10 = 80.
    expect(fits(holds, at("19:30"), 90, 10, 80)).toBe(true);
    expect(fits(holds, at("19:30"), 90, 11, 80)).toBe(false);
    // 21:00 → 22:30: only the 20:00 group remains (until 21:30).
    expect(fits(holds, at("21:00"), 90, 60, 80)).toBe(true);
    expect(fits(holds, at("21:00"), 90, 61, 80)).toBe(false);
  });

  it("an empty evening takes 80, not 81", () => {
    expect(fits([], at("19:00"), 90, 80, 80)).toBe(true);
    expect(fits([], at("19:00"), 90, 81, 80)).toBe(false);
  });
});
