import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Snackbar from "@mui/material/Snackbar";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { ApiError } from "../../api/client";
import { useApp } from "../../app/AppProviders";
import { useActiveHousehold, type Household } from "../household/activeHousehold";

const MAX_DISPLAY_NAME_LENGTH = 100;
const MAX_HOUSEHOLD_NAME_LENGTH = 30;
const SUGGESTIONS = ["わたしの家", "田中家", "自宅"];
const STEP_COUNT = 4;

type Step = 1 | 2 | 3 | 4;
type Destination = "/" | "/need-household";

function isValidLength(value: string, max: number): boolean {
  const length = Array.from(value.trim()).length;
  return length >= 1 && length <= max;
}

function registerMessageFor(error: unknown): string {
  if (error instanceof ApiError && error.status === 409) {
    return "すでに登録されています";
  }
  return "登録に失敗しました";
}

type Props = { onFinished: (to: Destination) => void };

export function OnboardingPage({ onFinished }: Props) {
  const { api } = useApp();
  const queryClient = useQueryClient();
  const { setActive } = useActiveHousehold();
  const [step, setStep] = useState<Step>(1);
  const [displayName, setDisplayName] = useState("");
  const [householdName, setHouseholdName] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  const finish = useMutation({
    mutationFn: async (): Promise<Destination> => {
      await api.POST("/api/residents", { body: { displayName: displayName.trim() } });
      let destination: Destination = "/need-household";
      if (householdName.trim() !== "") {
        try {
          const { data } = await api.POST("/api/households", {
            body: { name: householdName.trim() },
          });
          const household: Household | undefined = data;
          if (household === undefined) {
            throw new Error("empty response");
          }
          setActive(household.id);
          destination = "/";
        } catch {
          // 登録は済んでいるので、世帯だけ後からつくってもらう。
          setMessage("世帯を作成できませんでした");
        }
      }
      // 画面の振り分けが新しい世帯一覧を見られるよう、遷移の前に取り直させる。
      await queryClient.invalidateQueries({ queryKey: ["session"] });
      await queryClient.invalidateQueries({ queryKey: ["households"] });
      return destination;
    },
    onSuccess: (destination) => onFinished(destination),
    onError: (error) => {
      setMessage(registerMessageFor(error));
      // すでに登録済みなら、セッションを取り直してホームへ振り分け直させる。
      if (error instanceof ApiError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey: ["session"] });
      }
    },
  });

  const next = (event: FormEvent, to: Step) => {
    event.preventDefault();
    setStep(to);
  };

  const displayNameValid = isValidLength(displayName, MAX_DISPLAY_NAME_LENGTH);
  const householdNameValid = isValidLength(householdName, MAX_HOUSEHOLD_NAME_LENGTH);

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="flex w-full max-w-sm flex-col gap-4">
        <Typography variant="caption" color="text.secondary">
          {step} / {STEP_COUNT}
        </Typography>
        {step === 1 && (
          <>
            <Typography variant="h5" component="h1">
              ようこそ、mindstock へ
            </Typography>
            <Typography>
              はじめに、かんたんな初期設定をします。表示名を決めれば準備完了。世帯はあとからでもつくれます。
            </Typography>
            <ul className="list-disc pl-6">
              <li>表示名を決める(記録に残る名前)</li>
              <li>世帯をつくる(任意・あとでもOK)</li>
            </ul>
            <Button variant="contained" onClick={() => setStep(2)}>
              はじめる
            </Button>
          </>
        )}
        {step === 2 && (
          <form onSubmit={(event) => displayNameValid && next(event, 3)} className="contents">
            <Typography variant="h5" component="h1">
              お名前を教えてください
            </Typography>
            <Typography>
              補充や消費の記録に表示され、家族にも見えます。あとから変更できます。
            </Typography>
            <TextField
              label="表示名"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              autoFocus
            />
            <Button type="submit" variant="contained" disabled={!displayNameValid}>
              次へ
            </Button>
          </form>
        )}
        {step === 3 && (
          <form
            onSubmit={(event) => (householdNameValid ? next(event, 4) : event.preventDefault())}
            className="contents"
          >
            <Typography variant="h5" component="h1">
              世帯に名前をつけましょう
            </Typography>
            <Typography>
              在庫を共有する単位です。まずはあなた1人から。あとで家族を招待できます。今は決めなくても大丈夫です。
            </Typography>
            <TextField
              label="世帯名"
              value={householdName}
              onChange={(event) => setHouseholdName(event.target.value)}
              autoFocus
            />
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS.map((suggestion) => (
                <Chip
                  key={suggestion}
                  label={suggestion}
                  onClick={() => setHouseholdName(suggestion)}
                />
              ))}
            </div>
            <Button type="submit" variant="contained" disabled={!householdNameValid}>
              確認する
            </Button>
            <Button
              onClick={() => {
                setHouseholdName("");
                setStep(4);
              }}
            >
              あとで設定する（スキップ）
            </Button>
          </form>
        )}
        {step === 4 && (
          <>
            <Typography variant="h5" component="h1">
              この内容で始めます
            </Typography>
            <dl className="flex flex-col gap-2">
              <div>
                <dt className="text-sm text-gray-600">表示名</dt>
                <dd>{displayName.trim()}</dd>
              </div>
              <div>
                <dt className="text-sm text-gray-600">世帯</dt>
                <dd>{householdName.trim() === "" ? "—" : householdName.trim()}</dd>
              </div>
            </dl>
            <Typography variant="body2">
              あなたが世帯のオーナーになります。家族の招待は設定からいつでも。
            </Typography>
            <Button variant="contained" onClick={() => finish.mutate()} disabled={finish.isPending}>
              {finish.isPending ? "作成中…" : "mindstock を始める"}
            </Button>
            <Button onClick={() => setStep(3)} disabled={finish.isPending}>
              修正する
            </Button>
          </>
        )}
      </div>
      <Snackbar
        open={message !== null}
        message={message}
        autoHideDuration={6000}
        onClose={() => setMessage(null)}
      />
    </main>
  );
}
