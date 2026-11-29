import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import Radio from "@mui/material/Radio";
import RadioGroup from "@mui/material/RadioGroup";
import Typography from "@mui/material/Typography";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "../../api/client";
import type { components } from "../../api/schema.gen";
import { useApp } from "../../app/AppProviders";
import { showNotice } from "../../app/notice";
import type { Household } from "./activeHousehold";
import { roleDescription, roleLabel } from "./roles";

type GrantableRole = components["schemas"]["GrantableRole"];

const GRANTABLE_ROLES: GrantableRole[] = ["member", "viewer"];

type Props = { open: boolean; household: Household; onClose: () => void };

function InviteBody({ household, onClose }: Omit<Props, "open">) {
  const { api } = useApp();
  const queryClient = useQueryClient();
  const [role, setRole] = useState<GrantableRole>("member");
  const [pending, setPending] = useState(false);

  const householdId = household.id;
  const queryKey = ["invitations", householdId];

  const invitations = useQuery({
    queryKey,
    queryFn: async () => {
      const { data } = await api.GET("/api/households/{householdId}/invitations", {
        params: { path: { householdId } },
      });
      if (data === undefined) {
        throw new Error("empty response");
      }
      return data.invitations;
    },
  });

  // 失敗時は、除外済み・削除済みの世帯なら一覧を取り直してアクティブ世帯を選び直させる。
  const run = async (action: () => Promise<unknown>, failure: string) => {
    setPending(true);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        await queryClient.invalidateQueries({ queryKey: ["households"] });
      }
      showNotice(failure);
    } finally {
      setPending(false);
    }
  };

  const issue = () =>
    run(
      () =>
        api.POST("/api/households/{householdId}/invitations", {
          params: { path: { householdId } },
          body: { role },
        }),
      "招待コードを発行できませんでした",
    );

  const revoke = (code: string) =>
    run(
      () =>
        api.DELETE("/api/households/{householdId}/invitations/{code}", {
          params: { path: { householdId, code } },
        }),
      "招待コードを失効できませんでした",
    );

  const copy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      showNotice("コピーしました");
    } catch {
      showNotice("コピーできませんでした");
    }
  };

  const list = invitations.data ?? [];

  return (
    <>
      <DialogTitle>家族を招待</DialogTitle>
      <DialogContent className="flex flex-col gap-3">
        <Typography variant="body2">
          「{household.name}」に招待して、在庫を一緒に管理しましょう。コードを送るだけです。
        </Typography>
        <Typography variant="subtitle2" component="h3">
          参加したときの権限
        </Typography>
        <RadioGroup value={role} onChange={(event) => setRole(event.target.value as GrantableRole)}>
          {GRANTABLE_ROLES.map((value) => (
            <FormControlLabel
              key={value}
              value={value}
              control={<Radio />}
              label={
                <span className="flex flex-col">
                  <span>{roleLabel(value)}</span>
                  <Typography variant="caption">{roleDescription(value)}</Typography>
                </span>
              }
            />
          ))}
        </RadioGroup>
        <Button variant="contained" disabled={pending} onClick={() => void issue()}>
          {list.length === 0 ? "招待コードを発行" : "新しいコード"}
        </Button>
        {invitations.isSuccess && list.length === 0 && (
          <Typography variant="body2">まだ招待コードがありません</Typography>
        )}
        <ul className="flex flex-col gap-2">
          {list.map((invitation) => (
            <li key={invitation.code} className="flex flex-col gap-1">
              <Typography className="font-mono tracking-widest">{invitation.code}</Typography>
              <Typography variant="caption">{roleLabel(invitation.role)}</Typography>
              <Typography variant="caption">何度でも使えます</Typography>
              <div className="flex gap-2">
                <Button size="small" onClick={() => void copy(invitation.code)}>
                  コードをコピー
                </Button>
                <Button
                  size="small"
                  color="error"
                  disabled={pending}
                  onClick={() => void revoke(invitation.code)}
                >
                  失効する
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>閉じる</Button>
      </DialogActions>
    </>
  );
}

export function InviteDialog({ open, onClose, ...body }: Props) {
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <InviteBody {...body} onClose={onClose} />
    </Dialog>
  );
}
