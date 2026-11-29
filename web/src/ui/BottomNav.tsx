import { cx } from "./cx";

type Props = {
  items: ReadonlyArray<{ to: string; label: string }>;
  current: string;
  onSelect: (to: string) => void;
};

export function BottomNav({ items, current, onSelect }: Props) {
  return (
    <nav
      aria-label="メイン"
      className="fixed inset-x-5 bottom-[calc(1rem+env(safe-area-inset-bottom))] flex h-[60px] justify-around rounded-full bg-nav"
    >
      {items.map((item) => {
        const selected = item.to === current;
        return (
          <button
            key={item.to}
            type="button"
            aria-current={selected ? "page" : undefined}
            onClick={() => onSelect(item.to)}
            className={cx(
              "mt-2 flex h-11 items-center justify-center rounded-full px-4 text-[13px] font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white",
              selected ? "bg-primary text-ink" : "text-nav-ink",
            )}
          >
            {item.label}
          </button>
        );
      })}
    </nav>
  );
}
