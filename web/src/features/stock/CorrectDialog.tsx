import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import TextField from "@mui/material/TextField";
import { useState } from "react";
import { ApiError } from "../../api/client";
import { showNotice } from "../../app/notice";
import { QuantityStepper } from "../../ui/QuantityStepper";
import { useCorrect, useInvalidateStock, type Movement } from "./useStocks";

type Props = {
  open: boolean;
  movement: Movement;
  householdId: string;
  productId: string;
  onClose: () => void;
};

export function CorrectDialog({ open, movement, householdId, productId, onClose }: Props) {
  const correct = useCorrect(householdId, productId);
  const invalidate = useInvalidateStock(householdId, productId);
  const [quantity, setQuantity] = useState(movement.effectiveQuantity);
  const [reason, setReason] = useState("");

  const valid = reason.trim() !== "";

  const submit = async () => {
    if (!valid) {
      return;
    }
    try {
      await correct.mutateAsync({ movementId: movement.id, quantity, reason: reason.trim() });
      showNotice("訂正を記録しました");
      onClose();
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        showNotice("訂正すると在庫がマイナスになります");
        void invalidate();
        return;
      }
      if (error instanceof ApiError && error.status === 404) {
        showNotice("この記録は見つかりませんでした");
        void invalidate();
        onClose();
        return;
      }
      showNotice("保存できませんでした");
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>数量を訂正</DialogTitle>
      <DialogContent className="flex flex-col gap-4">
        <QuantityStepper value={quantity} min={1} onChange={setQuantity} />
        <TextField
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="訂正の理由（入力推奨）"
          slotProps={{ htmlInput: { maxLength: 255 } }}
        />
      </DialogContent>
      <DialogActions>
        <Button
          variant="contained"
          disabled={!valid || correct.isPending}
          onClick={() => void submit()}
        >
          訂正を記録する
        </Button>
      </DialogActions>
    </Dialog>
  );
}
