import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "../../api/client";
import { useApp } from "../../app/AppProviders";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { TextField } from "../../ui/TextField";
import type { Household } from "./activeHousehold";
import { isValidCode, normalizeCode } from "./inviteCode";
import { roleLabel } from "./roles";

const CODE_LENGTH = 6;

function messageFor(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 404) {
      return "招待コードが見つかりません";
    }
    if (error.status === 409) {
      return "この招待コードは無効です";
    }
    if (error.status === 400) {
      return "コードが正しくありません";
    }
    if (error.status === 429) {
      // 存在しないコードを続けて試した(総当たり対策)
      return "試行回数が多すぎます。しばらくしてからやり直してください";
    }
  }
  return "招待コードを確認できませんでした";
}

type Props = {
  open: boolean;
  onClose: () => void;
  onJoined: (household: Household) => void;
};

// 開いている間だけマウントするので、閉じるたびに破棄され、開くたびに空から始まる。
function JoinForm({ onClose, onJoined }: Omit<Props, "open">) {
  const { api } = useApp();
  const [input, setInput] = useState("");
  const code = normalizeCode(input);
  const valid = isValidCode(code);
  const malformed = code.length >= CODE_LENGTH && !valid;

  const preview = useQuery({
    queryKey: ["invitation-preview", code],
    enabled: valid,
    retry: false,
    queryFn: async () => {
      const { data } = await api.GET("/api/invitations/{code}", {
        params: { path: { code } },
      });
      if (data === undefined) {
        throw new Error("empty response");
      }
      return data;
    },
  });

  const join = useMutation({
    mutationFn: async (): Promise<Household> => {
      const { data } = await api.POST("/api/invitations/{code}/join", {
        params: { path: { code } },
      });
      if (data === undefined) {
        throw new Error("empty response");
      }
      return data;
    },
    onSuccess: (household) => onJoined(household),
  });

  let errorMessage: string | null = null;
  if (malformed) {
    errorMessage = "コードが正しくありません";
  } else if (valid && preview.isError) {
    errorMessage = messageFor(preview.error);
  } else if (join.isError) {
    errorMessage = messageFor(join.error);
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="招待コードで参加"
      description="家族や同居人から受け取った6桁のコードを入力してください。"
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            キャンセル
          </Button>
          <Button
            disabled={!valid || preview.data === undefined || join.isPending}
            onClick={() => join.mutate()}
          >
            参加する
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <TextField
          label="招待コード"
          value={code}
          onChange={(event) => {
            setInput(event.target.value);
            join.reset();
          }}
          className="font-mono tracking-[0.2em]"
          data-autofocus
          autoCapitalize="characters"
          autoComplete="off"
          error={errorMessage ?? undefined}
        />
        {valid && preview.data !== undefined && (
          <div className="flex flex-col gap-1 rounded-row bg-tint p-4">
            <span className="text-[13px] text-ink-sub">参加する世帯</span>
            <p className="m-0 text-lg font-bold text-ink">{preview.data.householdName}</p>
            <p className="m-0 text-sm text-ink-sub">権限：{roleLabel(preview.data.role)}</p>
          </div>
        )}
      </div>
    </Dialog>
  );
}

export function JoinCodeDialog({ open, onClose, onJoined }: Props) {
  return open ? <JoinForm onClose={onClose} onJoined={onJoined} /> : null;
}
