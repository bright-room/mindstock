import Button from "@mui/material/Button";
import Snackbar from "@mui/material/Snackbar";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { ApiError } from "../../api/client";
import { useApp } from "../../app/AppProviders";

const MAX_NAME_LENGTH = 100;

function isValid(name: string): boolean {
  const length = Array.from(name.trim()).length;
  return length >= 1 && length <= MAX_NAME_LENGTH;
}

function messageFor(error: unknown): string {
  if (error instanceof ApiError && error.status === 409) {
    return "すでに登録されています";
  }
  return "登録に失敗しました";
}

export function OnboardingNamePage({ onRegistered }: { onRegistered: () => void }) {
  const { api } = useApp();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  const register = useMutation({
    mutationFn: async (displayName: string) => {
      await api.POST("/api/residents", { body: { displayName } });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["session"] });
      onRegistered();
    },
    onError: (error) => {
      setMessage(messageFor(error));
      // すでに登録済みなら、セッションを取り直してホームへ振り分け直させる。
      if (error instanceof ApiError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey: ["session"] });
      }
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (isValid(name)) {
      register.mutate(name.trim());
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={submit} className="flex w-full max-w-sm flex-col gap-4">
        <Typography variant="h5" component="h1">
          表示名を入力してください
        </Typography>
        <TextField
          label="表示名"
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoFocus
        />
        <Button type="submit" variant="contained" disabled={!isValid(name) || register.isPending}>
          はじめる
        </Button>
      </form>
      <Snackbar
        open={message !== null}
        message={message}
        autoHideDuration={6000}
        onClose={() => setMessage(null)}
      />
    </main>
  );
}
