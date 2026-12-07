import { describe, expect, it } from "vitest";
import { dayLabel, groupByDay } from "@/lib/time";

const now = new Date(2026, 11, 7, 15, 0).getTime();
const hours = (h: number) => h * 60 * 60 * 1000;

describe("time helpers", () => {
  it("labels today and yesterday by calendar day", () => {
    expect(dayLabel(new Date(2026, 11, 7, 0, 5).getTime(), now)).toBe("Today");
    expect(dayLabel(new Date(2026, 11, 6, 23, 55).getTime(), now)).toBe("Yesterday");
    expect(dayLabel(new Date(2026, 11, 1, 12).getTime(), now, "en-GB")).toMatch(/1 Dec/);
  });

  it("groups items into day sections in order", () => {
    const items = [now, now - hours(1), now - hours(20), now - hours(50)];
    const groups = groupByDay(items, (t) => t, now);
    expect(groups.map((g) => [g.label, g.items.length])).toEqual([
      ["Today", 2],
      ["Yesterday", 1],
      [expect.any(String), 1],
    ]);
  });
});
