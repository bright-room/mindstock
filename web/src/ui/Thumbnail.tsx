import { cx } from "./cx";

const sizes = { 36: "size-9 text-sm", 40: "size-10 text-base", 48: "size-12 text-lg" };

type Props = { name: string; imageUrl?: string; size?: 36 | 40 | 48 };

export function Thumbnail({ name, imageUrl, size = 40 }: Props) {
  const box = cx(
    "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-sm bg-tint font-bold text-primary-ink",
    sizes[size],
  );
  if (imageUrl) {
    return (
      <span className={box}>
        <img src={imageUrl} alt={`${name}の画像`} className="size-full object-cover" />
      </span>
    );
  }
  return (
    <span aria-hidden="true" className={box}>
      {[...name][0] ?? ""}
    </span>
  );
}
