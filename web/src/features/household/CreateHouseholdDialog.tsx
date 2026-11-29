import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useApp } from "../../app/AppProviders";
import type { Household } from "./activeHousehold";

const MAX_NAME_LENGTH = 30;
const SUGGESTIONS = ["わたしの家", "実家", "別荘", "オフィス"];

function isValid(name: string): boolean {
  const length = Array.from(name.trim()).length;
  return length >= 1 && length <= MAX_NAME_LENGTH;
}

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated: (household: Household) => void;
};

// フォームは Dialog の子なので、閉じるたびに破棄され、開くたびに空から始まる。
function CreateForm({ onClose, onCreated }: Omit<Props, "open">) {
  const { api } = useApp();
  const [name, setName] = useState("");
  const [failed, setFailed] = useState(false);

  const create = useMutation({
    mutationFn: async (householdName: string): Promise<Household> => {
      const { data } = await api.POST("/api/households", {
        body: { name: householdName },
      });
      if (data === undefined) {
        throw new Error("empty response");
      }
      return data;
    },
    onSuccess: (household) => {
      setFailed(false);
      onCreated(household);
    },
    onError: () => setFailed(true),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (isValid(name)) {
      create.mutate(name.trim());
    }
  };

  return (
    <form onSubmit={submit}>
      <DialogTitle>世帯をつくる</DialogTitle>
      <DialogContent className="flex flex-col gap-4">
        <Typography variant="body2">
          在庫を共有する単位です。あなたがオーナーになります。あとから家族を招待できます。
        </Typography>
        <TextField
          label="世帯名"
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoFocus
          error={failed}
          helperText={failed ? "世帯を作成できませんでした" : undefined}
        />
        <div className="flex flex-wrap gap-2">
          {SUGGESTIONS.map((suggestion) => (
            <Chip key={suggestion} label={suggestion} onClick={() => setName(suggestion)} />
          ))}
        </div>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>キャンセル</Button>
        <Button type="submit" variant="contained" disabled={!isValid(name) || create.isPending}>
          {create.isPending ? "作成中…" : "この世帯をつくる"}
        </Button>
      </DialogActions>
    </form>
  );
}

export function CreateHouseholdDialog({ open, onClose, onCreated }: Props) {
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <CreateForm onClose={onClose} onCreated={onCreated} />
    </Dialog>
  );
}
