import { cx } from "./cx";

const sizes = { 32: "size-8 text-sm", 40: "size-10 text-base" };

export function Avatar({ name, size = 40 }: { name: string; size?: 32 | 40 }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-tint font-bold text-primary-ink",
        sizes[size],
      )}
    >
      {[...name][0] ?? ""}
    </span>
  );
}
