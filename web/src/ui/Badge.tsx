import type { ReactNode } from "react";
import { cx } from "./cx";

export function Badge({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cx(
        "whitespace-nowrap rounded-full bg-tint px-2 py-0.5 text-[11px] font-bold text-primary-ink",
        className,
      )}
    >
      {children}
    </span>
  );
}
