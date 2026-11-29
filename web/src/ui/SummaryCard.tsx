import { Check, ChevronRight } from "lucide-react";

type Props = {
  needCount: number;
  outCount: number;
  lowCount: number;
  wantCount: number;
  onClick: () => void;
};

const body = "flex items-center gap-3 rounded-card bg-surface px-4 py-3.5 text-left text-ink";
const tile =
  "flex size-12 shrink-0 items-center justify-center rounded-tile bg-tint-strong text-2xl font-extrabold text-primary-ink";

export function SummaryCard({ needCount, outCount, lowCount, wantCount, onClick }: Props) {
  if (needCount === 0) {
    return (
      <div className={body}>
        <span aria-hidden="true" className={tile}>
          <Check className="size-6" />
        </span>
        <span className="flex flex-1 flex-col gap-0.5">
          <span className="text-[15px] font-bold">在庫はぜんぶ足りています</span>
          <span className="text-[13px] text-ink-sub">いまのところ補充は不要です</span>
        </span>
      </div>
    );
  }
  const breakdown =
    wantCount > 0
      ? `在庫ぎれ ${outCount} ・ 在庫わずか ${lowCount} ・ 自分で追加 ${wantCount}`
      : `在庫ぎれ ${outCount} ・ 在庫わずか ${lowCount}`;
  return (
    <button
      type="button"
      onClick={onClick}
      className={`${body} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white`}
    >
      <span aria-hidden="true" className={tile}>
        {needCount}
      </span>
      <span className="flex flex-1 flex-col gap-0.5">
        <span className="text-[15px] font-bold">{`${needCount}点 買い物リストにあります`}</span>
        <span className="text-[13px] text-ink-sub">{breakdown}</span>
      </span>
      <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-band" />
    </button>
  );
}
