import { useId, useState, type FormEvent } from "react";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { TextField } from "../../ui/TextField";

type Props = {
  open: boolean;
  title: string;
  label: string;
  initial: string;
  maxLength: number;
  onClose: () => void;
  onSubmit: (value: string) => Promise<void>;
};

// 開いている間だけマウントするので、閉じるたびに破棄され、開くたびに initial から始まる。
function RenameForm({ title, label, initial, maxLength, onClose, onSubmit }: Omit<Props, "open">) {
  const formId = useId();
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
    <Dialog
      open
      onClose={onClose}
      title={title}
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            キャンセル
          </Button>
          <Button type="submit" form={formId} disabled={!valid || pending}>
            保存
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={(event) => void submit(event)}>
        <TextField
          label={label}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          data-autofocus
          error={failed ? "保存できませんでした" : undefined}
          hint={`${maxLength}文字まで`}
        />
      </form>
    </Dialog>
  );
}

export function RenameDialog({ open, onClose, ...form }: Props) {
  return open ? <RenameForm {...form} onClose={onClose} /> : null;
}
