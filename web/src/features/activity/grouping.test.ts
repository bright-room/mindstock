import { describe, expect, it } from "vitest";
import type { ActivityEntry } from "./useActivity";
import { dayLabel, groupByDay, timeOfDay } from "./grouping";

const now = new Date(2026, 10, 29, 12, 0);

function entry(id: number, at: Date): ActivityEntry {
  return {
    id,
    kind: "replenishment",
    quantity: 1,
    effectiveQuantity: 1,
    occurredAt: at.toISOString(),
    actor: { residentId: "r1", displayName: "太郎" },
    note: "",
    product: { id: "p1", name: "牛乳", unit: "個" },
  } as unknown as ActivityEntry;
}

describe("dayLabel", () => {
  it("今日・昨日・N日前・日付", () => {
    expect(dayLabel(new Date(2026, 10, 29, 0, 30), now)).toBe("今日");
    expect(dayLabel(new Date(2026, 10, 28, 23, 50), now)).toBe("昨日");
    expect(dayLabel(new Date(2026, 10, 26, 8, 0), now)).toBe("3日前");
    expect(dayLabel(new Date(2026, 10, 22, 8, 0), now)).toBe("2026-11-22");
  });
});

describe("groupByDay", () => {
  it("連続する同じ見出しをまとめる", () => {
    const entries = [
      entry(1, new Date(2026, 10, 29, 10, 0)),
      entry(2, new Date(2026, 10, 29, 9, 0)),
      entry(3, new Date(2026, 10, 28, 20, 0)),
    ];
    const groups = groupByDay(entries, now);
    expect(groups.map((g) => [g.label, g.entries.map((e) => e.id)])).toEqual([
      ["今日", [1, 2]],
      ["昨日", [3]],
    ]);
  });
});

describe("timeOfDay", () => {
  it("時は 0 埋めしない", () => {
    expect(timeOfDay(new Date(2026, 10, 29, 9, 5))).toBe("9:05");
  });
});
