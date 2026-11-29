const CODE_PATTERN = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/;

// サーバと同じく、前後の空白を除いて大文字にしてから扱う。
export function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isValidCode(normalized: string): boolean {
  return CODE_PATTERN.test(normalized);
}
