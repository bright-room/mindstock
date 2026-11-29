import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cx } from "./cx";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  tone?: "surface" | "onBand" | "inverse";
  children: ReactNode;
};

const tones = {
  surface: "bg-surface border border-line text-ink",
  onBand: "bg-white/16 text-white",
  inverse: "bg-surface text-band",
};

export function IconButton({
  label,
  tone = "surface",
  type = "button",
  className,
  children,
  ...rest
}: Props) {
  return (
    <button
      {...rest}
      type={type}
      aria-label={label}
      className={cx(
        "inline-flex size-11 items-center justify-center rounded-full disabled:opacity-[0.45] focus-visible:outline-2 focus-visible:outline-offset-2",
        tone !== "surface" ? "focus-visible:outline-white" : "focus-visible:outline-primary-ink",
        tones[tone],
        className,
      )}
    >
      {children}
    </button>
  );
}
