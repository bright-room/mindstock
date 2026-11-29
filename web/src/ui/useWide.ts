import { useSyncExternalStore } from "react";

const QUERY = "(min-width:840px)";

// matchMedia を持たない環境(jsdom 等)では狭い画面として扱う。
function query(): MediaQueryList | null {
  return typeof window.matchMedia === "function" ? window.matchMedia(QUERY) : null;
}

function subscribe(onChange: () => void): () => void {
  const mql = query();
  if (mql === null) return () => {};
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

function getSnapshot(): boolean {
  return query()?.matches ?? false;
}

export function useWide(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
