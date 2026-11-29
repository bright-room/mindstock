import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cx } from "./cx";
import { Spinner } from "./Spinner";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "md" | "sm";
  loading?: boolean;
  icon?: ReactNode;
  // 帯(bg-band)の上に置くとき true。フォーカスリングを白にする
  onBand?: boolean;
};

const variants = {
  primary: "bg-primary text-ink",
  secondary: "bg-surface border border-line text-ink",
  ghost: "text-primary-ink",
  danger: "bg-status-out text-status-out-ink",
};

const sizes = {
  md: "h-11 px-5 text-base",
  // 見た目は 36px のまま、押せる領域だけ上下に 4px 広げて 44px にする
  sm: "relative h-9 px-4 text-sm after:absolute after:inset-x-0 after:-inset-y-1 after:content-['']",
};

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  icon,
  onBand = false,
  type = "button",
  className,
  disabled,
  children,
  ...rest
}: Props) {
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading ? "true" : undefined}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-full font-bold disabled:opacity-[0.45] focus-visible:outline-2 focus-visible:outline-offset-2",
        onBand ? "focus-visible:outline-white" : "focus-visible:outline-primary-ink",
        variants[variant],
        sizes[size],
        className,
      )}
    >
      {loading ? <Spinner decorative /> : icon}
      {children}
    </button>
  );
}
