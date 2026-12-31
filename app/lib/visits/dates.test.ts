import { describe, expect, it } from "vitest";
import { isVisitDate, localVisitDate, visitStreak } from "./dates";

describe("visit streak calendar", () => {
  it("deduplicates dates and resets after a missed day", () => {
    expect(visitStreak(["2026-12-26", "2026-12-27", "2026-12-27"], "2026-12-27")).toBe(2);
    expect(visitStreak(["2026-12-26", "2026-12-27", "2026-12-29"], "2026-12-29")).toBe(1);
  });
  it("joins unordered days and crosses month and leap-day boundaries", () => {
    expect(visitStreak(["2024-03-01", "2024-02-28", "2024-02-29"], "2024-03-01")).toBe(3);
    expect(visitStreak(["2026-12-31", "2027-01-01"], "2027-01-01")).toBe(2);
  });
  it("does not accept invalid dates or fill gaps", () => {
    expect(isVisitDate("2026-02-29")).toBe(false);
    expect(visitStreak(["2026-01-01", "2026-01-03"], "2026-01-03")).toBe(1);
    expect(visitStreak(["2026-01-01"], "2026-01-02")).toBe(0);
  });
  it("uses the device local calendar components across midnight and handles clock jumps without inventing visits", () => {
    expect(localVisitDate(new Date(2026, 11, 29, 0, 0))).toBe("2026-12-29");
    expect(localVisitDate(new Date(2026, 11, 29, 23, 59))).toBe("2026-12-29");
    // Clock set backwards to an earlier day: future recorded dates do not invent a streak for today.
    expect(visitStreak(["2026-12-29", "2026-12-30"], "2026-12-28")).toBe(0);
    // Clock jumps forward across a gap: resets to 0 until today is actually recorded.
    expect(visitStreak(["2026-12-28", "2026-12-29"], "2026-12-31")).toBe(0);
  });
});
