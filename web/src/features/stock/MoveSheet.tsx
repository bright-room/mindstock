import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Drawer from "@mui/material/Drawer";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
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
import { QuantityStepper } from "../../ui/QuantityStepper";
import type { Stock } from "./stockLabels";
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
    <Drawer anchor="bottom" open={open} onClose={onClose}>
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4 p-4">
        <Typography variant="h6" component="h2">
          {isConsume ? "消費する" : "補充する"}
        </Typography>
        <Typography variant="body2">{`${product.name}（現在 ${stock.quantity}${product.unit}）`}</Typography>
        <QuantityStepper value={quantity} min={1} onChange={setQuantity} />
        {negative && (
          <Typography role="alert" color="warning" variant="body2">
            マイナス在庫
          </Typography>
        )}
        {!hideDate && (
          <>
            <Typography variant="subtitle2">いつの出来事？</Typography>
            <div className="flex flex-wrap items-center gap-2">
              {DATE_CHIPS.map(({ label, daysAgo }) => {
                const value = daysBefore(today, daysAgo);
                return (
                  <Chip
                    key={label}
                    label={label}
                    clickable
                    color={toInputValue(date) === toInputValue(value) ? "primary" : "default"}
                    onClick={() => setDate(value)}
                  />
                );
              })}
              <TextField
                type="date"
                size="small"
                value={toInputValue(date)}
                onChange={(event) => {
                  const picked = fromInputValue(event.target.value);
                  if (picked === null) {
                    return;
                  }
                  // max は手入力を止めないので、未来日は今日に丸める
                  setDate(toInputValue(picked) > todayValue ? localDateOf(today) : picked);
                }}
                slotProps={{ htmlInput: { max: todayValue, "aria-label": "日付" } }}
              />
            </div>
          </>
        )}
        <TextField
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder={isConsume ? "メモ（任意）" : "メモ（任意・まとめ買い 等）"}
          slotProps={{ htmlInput: { maxLength: 255 } }}
        />
        <Button variant="contained" disabled={pending || negative} onClick={() => void submit()}>
          {`${quantity}${product.unit} ${verb}`}
        </Button>
      </div>
    </Drawer>
  );
}
