import { ChevronDown } from "lucide-react";
import { cx } from "./cx";

type Props = {
  householdName?: string;
  onSwitchHousehold: () => void;
  items: ReadonlyArray<{ to: string; label: string }>;
  current: string;
  onSelect: (to: string) => void;
  onOpenNotifications: () => void;
};

const itemClass =
  "flex h-11 w-full items-center rounded-sm px-3 text-left text-[15px] font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-ink";

export function Sidebar({
  householdName,
  onSwitchHousehold,
  items,
  current,
  onSelect,
  onOpenNotifications,
}: Props) {
  return (
    <nav
      aria-label="メイン"
      className="fixed inset-y-0 left-0 flex w-60 flex-col gap-1 border-r border-line bg-surface p-3"
    >
      <button
        type="button"
        onClick={onSwitchHousehold}
        className={cx(itemClass, "mb-2 justify-between text-ink")}
      >
        {householdName}
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {items.map((item) => {
        const selected = item.to === current;
        return (
          <button
            key={item.to}
            type="button"
            aria-current={selected ? "page" : undefined}
            onClick={() => onSelect(item.to)}
            className={cx(itemClass, selected ? "bg-tint text-primary-ink" : "text-ink")}
          >
            {item.label}
          </button>
        );
      })}
      <button type="button" onClick={onOpenNotifications} className={cx(itemClass, "text-ink")}>
        お知らせ
      </button>
    </nav>
  );
}
