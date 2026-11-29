import { cx } from "./cx";
import { useSlidingIndicator } from "./useSlidingIndicator";

type Props = {
  items: ReadonlyArray<{ to: string; label: string }>;
  current: string;
  onSelect: (to: string) => void;
};

export function BottomNav({ items, current, onSelect }: Props) {
  const { containerRef, style, animate } = useSlidingIndicator<HTMLElement>(current);
  return (
    <nav
      ref={containerRef}
      aria-label="メイン"
      className="fixed inset-x-5 bottom-[calc(1rem+env(safe-area-inset-bottom))] mx-auto flex h-[60px] max-w-md justify-around rounded-full bg-nav"
    >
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
            className={cx(
              "relative mt-2 flex h-11 items-center justify-center rounded-full px-4 text-[13px] font-bold transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:transition-none",
              selected ? "text-ink" : "text-nav-ink",
            )}
          >
            {item.label}
          </button>
        );
      })}
    </nav>
  );
}
