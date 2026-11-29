import { describe, expect, it } from "vitest";
import { daysBefore, fromInputValue, occurredAtOf, toInputValue } from "./occurredAt";

describe("occurredAtOf", () => {
  it("選んだローカル日付に now の時刻を合わせる", () => {
    const now = new Date(2026, 10, 29, 14, 5, 9);
    const got = new Date(occurredAtOf({ y: 2026, m: 11, d: 27 }, now));
    expect(got.getTime()).toBe(new Date(2026, 10, 27, 14, 5, 9).getTime());
  });

  // 深夜 0:30 に「昨日」を選んでも、UTC の日付ではなくローカル日付で 1 日前になる
  it("深夜 0:30 でも前日のローカル 0:30 になる", () => {
    const now = new Date(2026, 10, 29, 0, 30, 0);
    const got = occurredAtOf({ y: 2026, m: 11, d: 28 }, now);
    expect(got).toBe(new Date(2026, 10, 28, 0, 30, 0).toISOString());
  });
});

describe("日付の補助", () => {
  it("daysBefore は月をまたぐ", () => {
    expect(daysBefore(new Date(2026, 11, 1), 2)).toEqual({ y: 2026, m: 11, d: 29 });
  });

  it("入力値と相互変換できる", () => {
    expect(toInputValue({ y: 2026, m: 3, d: 5 })).toBe("2026-03-05");
    expect(fromInputValue("2026-03-05")).toEqual({ y: 2026, m: 3, d: 5 });
    expect(fromInputValue("")).toBeNull();
  });
});
