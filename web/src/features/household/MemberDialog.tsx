import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import Radio from "@mui/material/Radio";
import RadioGroup from "@mui/material/RadioGroup";
import Typography from "@mui/material/Typography";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "../../api/client";
import type { components } from "../../api/schema.gen";
import { useApp } from "../../app/AppProviders";
import { showNotice } from "../../app/notice";
import type { Household } from "./activeHousehold";
import { isOwner, roleDescription, roleLabel } from "./roles";

type Member = Household["members"][number];
type GrantableRole = components["schemas"]["GrantableRole"];

const GRANTABLE_ROLES: GrantableRole[] = ["member", "viewer"];

type Props = { open: boolean; household: Household; member: Member; onClose: () => void };

function MemberBody({ household, member, onClose }: Omit<Props, "open">) {
  const { api } = useApp();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);

  const params = { path: { householdId: household.id, residentId: member.residentId } };

  const fail = async (error: unknown, conflictMessage: string, fallback: string) => {
    if (error instanceof ApiError && error.status === 404) {
      // 除外済み・削除済みの対象。世帯一覧を取り直してアクティブ世帯を選び直させる。
      await queryClient.invalidateQueries({ queryKey: ["households"] });
      showNotice(fallback);
    } else if (error instanceof ApiError && error.status === 409) {
      showNotice(conflictMessage);
    } else {
      showNotice(fallback);
    }
  };

  const changeRole = async (role: GrantableRole) => {
    if (role === member.role) {
      return;
    }
    setPending(true);
    try {
      await api.PATCH("/api/households/{householdId}/members/{residentId}", {
        params,
        body: { role },
      });
      await queryClient.invalidateQueries({ queryKey: ["households"] });
    } catch (error) {
      await fail(error, "オーナーの権限は変更できません。", "権限を変更できませんでした");
    } finally {
      setPending(false);
    }
  };

  const remove = async () => {
    setConfirming(false);
    setPending(true);
    try {
      await api.DELETE("/api/households/{householdId}/members/{residentId}", { params });
      await queryClient.invalidateQueries({ queryKey: ["households"] });
      onClose();
    } catch (error) {
      await fail(error, "オーナーは外せません。", "世帯から外せませんでした");
    } finally {
      setPending(false);
    }
  };

  const editable = isOwner(household.myRole) && !isOwner(member.role);

  return (
    <>
      <DialogTitle>メンバー</DialogTitle>
      <DialogContent className="flex flex-col gap-3">
        <Typography variant="subtitle1">{member.displayName}</Typography>
        {isOwner(member.role) && (
          <Typography variant="body2">
            世帯のオーナーです。すべての在庫とメンバーを管理できます。
          </Typography>
        )}
        {!isOwner(household.myRole) && !isOwner(member.role) && (
          <>
            <Typography>{roleLabel(member.role)}</Typography>
            <Typography variant="body2">
              権限の変更やメンバーの削除はオーナーのみ行えます。
            </Typography>
          </>
        )}
        {editable && (
          <>
            <Typography variant="subtitle2" component="h3">
              権限
            </Typography>
            <RadioGroup
              value={member.role}
              onChange={(event) => void changeRole(event.target.value as GrantableRole)}
            >
              {GRANTABLE_ROLES.map((role) => (
                <FormControlLabel
                  key={role}
                  value={role}
                  disabled={pending}
                  control={<Radio />}
                  label={
                    <span className="flex flex-col">
                      <span>{roleLabel(role)}</span>
                      <Typography variant="caption">{roleDescription(role)}</Typography>
                    </span>
                  }
                />
              ))}
            </RadioGroup>
            <Button
              color="error"
              variant="outlined"
              disabled={pending}
              onClick={() => setConfirming(true)}
            >
              世帯から外す
            </Button>
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>閉じる</Button>
      </DialogActions>
      <Dialog open={confirming} onClose={() => setConfirming(false)}>
        <DialogContent>
          <DialogContentText>
            {member.displayName} さんを世帯から外しますか? 共有はすぐに解除されます。
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirming(false)}>やめる</Button>
          <Button color="error" onClick={() => void remove()}>
            外す
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

export function MemberDialog({ open, onClose, ...body }: Props) {
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <MemberBody {...body} onClose={onClose} />
    </Dialog>
  );
}
