import { useState } from "react";
import { ApiError } from "../../api/client";
import { showNotice } from "../../app/notice";
import {
  daysBefore,
  fromInputValue,
  localDateOf,
  occurredAtOf,
  toInputValue,
  type LocalDate,
} from "./occurredAt";
import { Button } from "../../ui/Button";
import { QuantityStepper } from "../../ui/QuantityStepper";
import { Sheet } from "../../ui/Sheet";
import { TextField } from "../../ui/TextField";
import { MAX_QUANTITY, type Stock } from "./stockLabels";
import { useConsume, useInvalidateStock, useReplenish } from "./useStocks";

type Props = {
  open: boolean;
  mode: "replenish" | "consume";
  stock: Stock;
  householdId: string;
  // true のとき日付欄を出さず、発生時刻は送信時の現在時刻にする(買い物リストからの補充)
  hideDate?: boolean;
  onClose: () => void;
};

const DATE_CHIPS = [
  { label: "今日", daysAgo: 0 },
  { label: "昨日", daysAgo: 1 },
  { label: "おととい", daysAgo: 2 },
];

export function MoveSheet({ open, mode, stock, householdId, hideDate = false, onClose }: Props) {
  const { product } = stock;
  const replenish = useReplenish(householdId, product.id);
  const consume = useConsume(householdId, product.id);
  const invalidate = useInvalidateStock(householdId, product.id);
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState("");
  const [today] = useState(() => new Date());
  const [date, setDate] = useState<LocalDate>(() => localDateOf(today));

  const isConsume = mode === "consume";
  const verb = isConsume ? "消費" : "補充";
  const negative = isConsume && stock.quantity - quantity < 0;
  const overLimit = !isConsume && stock.quantity + quantity > MAX_QUANTITY;
  const todayValue = toInputValue(localDateOf(today));
  const pending = replenish.isPending || consume.isPending;

  const submit = async () => {
    const mutation = isConsume ? consume : replenish;
    try {
      await mutation.mutateAsync({
        quantity,
        occurredAt: hideDate ? new Date().toISOString() : occurredAtOf(date, new Date()),
        note: note.trim(),
      });
      showNotice(isConsume ? "消費しました" : "補充しました");
      onClose();
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        // 画面の数字が古い(他の端末で在庫が減った・アーカイブされた)。取り直して閉じる
        showNotice(isConsume ? "在庫が足りません" : "この商品はアーカイブされています");
        void invalidate();
        onClose();
        return;
      }
      showNotice("保存できませんでした");
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title={isConsume ? "消費する" : "補充する"}>
      <div className="flex flex-col gap-4">
        <p className="m-0 text-sm text-ink-sub">{`${product.name}（現在 ${stock.quantity}${product.unit}）`}</p>
        <QuantityStepper value={quantity} min={1} max={MAX_QUANTITY} onChange={setQuantity} />
        {negative && (
          <p role="alert" className="m-0 rounded-sm bg-status-out px-3 py-2 text-center text-sm font-bold text-status-out-ink">
            マイナス在庫
          </p>
        )}
        {overLimit && (
          <p role="alert" className="m-0 rounded-sm bg-status-out px-3 py-2 text-center text-sm font-bold text-status-out-ink">
            在庫の上限(999,999)を超えます
          </p>
        )}
        {!hideDate && (
          <>
            <p className="m-0 text-sm font-bold">いつの出来事？</p>
            <div className="flex flex-wrap items-center gap-2">
              {DATE_CHIPS.map(({ label, daysAgo }) => {
                const value = daysBefore(today, daysAgo);
                const selected = toInputValue(date) === toInputValue(value);
                return (
                  <Button
                    key={label}
                    size="sm"
                    variant={selected ? "primary" : "secondary"}
                    aria-pressed={selected}
                    onClick={() => setDate(value)}
                  >
                    {label}
                  </Button>
                );
              })}
            </div>
            <TextField
              label="日付"
              type="date"
              value={toInputValue(date)}
              max={todayValue}
              onChange={(event) => {
                const picked = fromInputValue(event.target.value);
                if (picked === null) {
                  return;
                }
                // max は手入力を止めないので、未来日は今日に丸める
                setDate(toInputValue(picked) > todayValue ? localDateOf(today) : picked);
              }}
            />
          </>
        )}
        <TextField
          label="メモ"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder={isConsume ? "メモ（任意）" : "メモ（任意・まとめ買い 等）"}
          maxLength={255}
        />
        <Button disabled={pending || negative || overLimit} onClick={() => void submit()}>
          {`${quantity}${product.unit} ${verb}`}
        </Button>
      </div>
    </Sheet>
  );
}
