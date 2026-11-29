import { toInputValue, localDateOf } from "../stock/occurredAt";
import type { ActivityEntry } from "./useActivity";

// ローカル日付(暦日)の差。夏時間などで 24h 未満/超になっても暦日で数える。
function dayDiff(at: Date, now: Date): number {
  const a = Date.UTC(at.getFullYear(), at.getMonth(), at.getDate());
  const b = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((b - a) / 86_400_000);
}

export function dayLabel(at: Date, now: Date): string {
  const diff = dayDiff(at, now);
  if (diff <= 0) {
    return "今日";
  }
  if (diff === 1) {
    return "昨日";
  }
  if (diff < 7) {
    return `${diff}日前`;
  }
  return toInputValue(localDateOf(at));
}

export function groupByDay(
  entries: ActivityEntry[],
  now: Date,
): { label: string; entries: ActivityEntry[] }[] {
  const groups: { label: string; entries: ActivityEntry[] }[] = [];
  for (const entry of entries) {
    const label = dayLabel(new Date(entry.occurredAt), now);
    const last = groups[groups.length - 1];
    if (last !== undefined && last.label === label) {
      last.entries.push(entry);
    } else {
      groups.push({ label, entries: [entry] });
    }
  }
  return groups;
}

export function timeOfDay(at: Date): string {
  return `${at.getHours()}:${String(at.getMinutes()).padStart(2, "0")}`;
}
