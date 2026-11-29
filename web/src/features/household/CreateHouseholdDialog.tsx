import { useMutation } from "@tanstack/react-query";
import { useId, useState, type FormEvent } from "react";
import { useApp } from "../../app/AppProviders";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { TextField } from "../../ui/TextField";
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

// 開いている間だけマウントするので、閉じるたびに破棄され、開くたびに空から始まる。
function CreateForm({ onClose, onCreated }: Omit<Props, "open">) {
  const { api } = useApp();
  const formId = useId();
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
    <Dialog
      open
      onClose={onClose}
      title="世帯をつくる"
      description="在庫を共有する単位です。あなたがオーナーになります。あとから家族を招待できます。"
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            キャンセル
          </Button>
          <Button type="submit" form={formId} disabled={!isValid(name) || create.isPending}>
            {create.isPending ? "作成中…" : "この世帯をつくる"}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4">
        <TextField
          label="世帯名"
          value={name}
          onChange={(event) => setName(event.target.value)}
          data-autofocus
          error={failed ? "世帯を作成できませんでした" : undefined}
        />
        <div className="flex flex-wrap gap-2">
          {SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => setName(suggestion)}
              className="min-h-11 rounded-full bg-tint px-4 text-sm font-bold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-ink"
            >
              {suggestion}
            </button>
          ))}
        </div>
      </form>
    </Dialog>
  );
}

export function CreateHouseholdDialog({ open, onClose, onCreated }: Props) {
  return open ? <CreateForm onClose={onClose} onCreated={onCreated} /> : null;
}
