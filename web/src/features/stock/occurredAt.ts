export type LocalDate = { y: number; m: number; d: number };

// その日付(ブラウザのローカル日付)に now の時・分・秒を合わせた瞬間を ISO 8601 で返す。
export function occurredAtOf(date: LocalDate, now: Date): string {
  return new Date(
    date.y,
    date.m - 1,
    date.d,
    now.getHours(),
    now.getMinutes(),
    now.getSeconds(),
    now.getMilliseconds(),
  ).toISOString();
}

export function localDateOf(now: Date): LocalDate {
  return { y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate() };
}

// base の n 日前のローカル日付。
export function daysBefore(base: Date, n: number): LocalDate {
  return localDateOf(new Date(base.getFullYear(), base.getMonth(), base.getDate() - n));
}

// <input type="date"> の値(YYYY-MM-DD)との相互変換。
export function toInputValue(date: LocalDate): string {
  const pad = (n: number, w: number) => String(n).padStart(w, "0");
  return `${pad(date.y, 4)}-${pad(date.m, 2)}-${pad(date.d, 2)}`;
}

export function fromInputValue(value: string): LocalDate | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match === null) {
    return null;
  }
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}
