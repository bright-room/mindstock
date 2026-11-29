import { LayoutGrid, List } from "lucide-react";
import { cx } from "./cx";

type Props = { value: "list" | "grid"; onChange: (v: "list" | "grid") => void };

const items = [
  { value: "list", label: "リスト", Icon: List },
  { value: "grid", label: "グリッド", Icon: LayoutGrid },
] as const;

export function ViewToggle({ value, onChange }: Props) {
  return (
    <div className="inline-flex rounded-full bg-tint-muted p-[3px]">
      {items.map(({ value: v, label, Icon }) => (
        <button
          key={v}
          type="button"
          aria-label={label}
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={cx(
            // 見た目は 44×32、押せる範囲は疑似要素で縦 44px まで広げる
            "relative inline-flex h-8 w-11 items-center justify-center rounded-full after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-ink",
            value === v ? "bg-surface text-primary-ink" : "text-ink-sub",
          )}
        >
          <Icon aria-hidden="true" className="size-[18px]" />
        </button>
      ))}
    </div>
  );
}
