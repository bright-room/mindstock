import { useRef } from "react";

// Radix Dialog は Trigger を使わない制御モードだと閉じたときにフォーカスを戻さない。
// 開く直前にフォーカスしていた要素を覚えておき、閉じたら戻す。
export function useRestoreFocus() {
  const previous = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: (event: Event) => {
      previous.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      // 開いた直後は最初のボタンでなく dialog 自体にフォーカスし、リングは Tab を押してから出す
      event.preventDefault();
      if (event.target instanceof HTMLElement) {
        event.target.focus();
      }
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      previous.current?.focus();
    },
  };
}
