export const MAX_UNIT_LENGTH = 10;
const MAX_NAME_LENGTH = 150;
const MAX_MINIMUM_STOCK = 999_999;

// 前後の空白を除いた文字数(サーバと同じく rune 数)。
export const textLength = (text: string) => Array.from(text.trim()).length;

export function isValidName(name: string): boolean {
  const length = textLength(name);
  return length >= 1 && length <= MAX_NAME_LENGTH;
}

export function isValidUnit(unit: string): boolean {
  const length = textLength(unit);
  return length >= 1 && length <= MAX_UNIT_LENGTH;
}

// 0 以上 999,999 以下の整数だけを受け付ける(サーバの上限と同じ)。不正なら null。
export function parseMinimumStock(text: string): number | null {
  if (!/^[0-9]+$/.test(text.trim())) {
    return null;
  }
  const value = Number(text);
  return value <= MAX_MINIMUM_STOCK ? value : null;
}
