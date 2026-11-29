import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cx } from "./cx";
import { Spinner } from "./Spinner";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "md" | "sm";
  loading?: boolean;
  icon?: ReactNode;
};

const variants = {
  primary: "bg-primary text-ink",
  secondary: "bg-surface border border-line text-ink",
  ghost: "text-primary-ink",
  danger: "bg-status-out text-status-out-ink",
};

const sizes = {
  md: "h-11 px-5 text-base",
  sm: "h-9 px-4 text-sm",
};

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  icon,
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
        "inline-flex items-center justify-center gap-2 rounded-full font-bold disabled:opacity-[0.45] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-ink",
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
