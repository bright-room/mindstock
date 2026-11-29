import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import TextField from "@mui/material/TextField";
import { useState, type FormEvent } from "react";

type Props = {
  open: boolean;
  title: string;
  label: string;
  initial: string;
  maxLength: number;
  onClose: () => void;
  onSubmit: (value: string) => Promise<void>;
};

// フォームは Dialog の子なので、閉じるたびに破棄され、開くたびに initial から始まる。
function RenameForm({ title, label, initial, maxLength, onClose, onSubmit }: Omit<Props, "open">) {
  const [value, setValue] = useState(initial);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  const length = Array.from(value.trim()).length;
  const valid = length >= 1 && length <= maxLength;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!valid) {
      return;
    }
    setPending(true);
    try {
      await onSubmit(value.trim());
      onClose();
    } catch {
      setFailed(true);
      setPending(false);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)}>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <TextField
          label={label}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          autoFocus
          fullWidth
          margin="dense"
          error={failed}
          helperText={failed ? "保存できませんでした" : `${maxLength}文字まで`}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>キャンセル</Button>
        <Button type="submit" variant="contained" disabled={!valid || pending}>
          保存
        </Button>
      </DialogActions>
    </form>
  );
}

export function RenameDialog({ open, onClose, ...form }: Props) {
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <RenameForm {...form} onClose={onClose} />
    </Dialog>
  );
}
