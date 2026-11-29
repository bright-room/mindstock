import { ChevronDown } from "lucide-react";
import { cx } from "./cx";
import { useSlidingIndicator } from "./useSlidingIndicator";

type Props = {
  householdName?: string;
  onSwitchHousehold: () => void;
  items: ReadonlyArray<{ to: string; label: string }>;
  current: string;
  onSelect: (to: string) => void;
  onOpenNotifications: () => void;
};

const itemClass =
  "relative flex h-11 w-full items-center rounded-full px-4 text-left text-[15px] font-bold transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:transition-none";

export function Sidebar({
  householdName,
  onSwitchHousehold,
  items,
  current,
  onSelect,
  onOpenNotifications,
}: Props) {
  const { containerRef, style, animate } = useSlidingIndicator<HTMLDivElement>(current);
  return (
    <nav
      aria-label="メイン"
      className="fixed inset-y-0 left-0 flex w-60 flex-col gap-1 bg-nav p-3"
    >
      <button
        type="button"
        onClick={onSwitchHousehold}
        className={cx(itemClass, "mb-2 justify-between text-white")}
      >
        {householdName}
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      <div ref={containerRef} className="relative flex flex-col gap-1">
        <span
          aria-hidden="true"
          data-testid="nav-indicator"
          style={style}
          className={cx(
            "pointer-events-none absolute left-0 top-0 rounded-full bg-primary",
            animate && "transition-[transform,width,height] duration-300 ease-out motion-reduce:transition-none",
          )}
        />
        {items.map((item) => {
          const selected = item.to === current;
          return (
            <button
              key={item.to}
              type="button"
              aria-current={selected ? "page" : undefined}
              onClick={() => onSelect(item.to)}
              className={cx(itemClass, selected ? "text-ink" : "text-nav-ink")}
            >
              {item.label}
            </button>
          );
        })}
      </div>
      <button type="button" onClick={onOpenNotifications} className={cx(itemClass, "text-nav-ink")}>
        お知らせ
      </button>
    </nav>
  );
}
