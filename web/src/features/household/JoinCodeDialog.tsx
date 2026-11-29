import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "../../api/client";
import { useApp } from "../../app/AppProviders";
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
  }
  return "招待コードを確認できませんでした";
}

type Props = {
  open: boolean;
  onClose: () => void;
  onJoined: (household: Household) => void;
};

// フォームは Dialog の子なので、閉じるたびに破棄され、開くたびに空から始まる。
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
    <>
      <DialogTitle>招待コードで参加</DialogTitle>
      <DialogContent className="flex flex-col gap-4">
        <Typography variant="body2">
          家族や同居人から受け取った6桁のコードを入力してください。
        </Typography>
        <TextField
          label="招待コード"
          value={code}
          onChange={(event) => {
            setInput(event.target.value);
            join.reset();
          }}
          autoFocus
          error={errorMessage !== null}
          helperText={errorMessage ?? undefined}
        />
        {valid && preview.data !== undefined && (
          <div className="flex flex-col gap-1">
            <Typography variant="caption">参加する世帯</Typography>
            <Typography variant="h6" component="p">
              {preview.data.householdName}
            </Typography>
            <Typography variant="body2">権限：{roleLabel(preview.data.role)}</Typography>
          </div>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>キャンセル</Button>
        <Button
          variant="contained"
          disabled={!valid || preview.data === undefined || join.isPending}
          onClick={() => join.mutate()}
        >
          参加する
        </Button>
      </DialogActions>
    </>
  );
}

export function JoinCodeDialog({ open, onClose, onJoined }: Props) {
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <JoinForm onClose={onClose} onJoined={onJoined} />
    </Dialog>
  );
}
