import { useSyncExternalStore } from "react";

// 画面遷移をまたいで見せたい通知を持つ、アプリ全体で 1 つのストア。
let current: string | null = null;
const listeners = new Set<() => void>();

function emit(next: string | null): void {
  current = next;
  listeners.forEach((listener) => listener());
}

export function showNotice(message: string): void {
  emit(message);
}

export function clearNotice(): void {
  emit(null);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useNotice(): string | null {
  return useSyncExternalStore(subscribe, () => current);
}
