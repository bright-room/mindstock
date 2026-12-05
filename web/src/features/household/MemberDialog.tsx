import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "../../api/client";
import type { components } from "../../api/schema.gen";
import { useApp } from "../../app/AppProviders";
import { showNotice } from "../../app/notice";
import { Avatar } from "../../ui/Avatar";
import { Button } from "../../ui/Button";
import { Checkbox } from "../../ui/Checkbox";
import { Dialog } from "../../ui/Dialog";
import { RadioGroup } from "../../ui/RadioGroup";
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
  // 外した人が手元の古いコードで再参加できないよう、既定で招待も失効させる
  const [revokeInvitations, setRevokeInvitations] = useState(true);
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
      await api.DELETE("/api/households/{householdId}/members/{residentId}", {
        params: revokeInvitations ? { ...params, query: { revokeInvitations: true } } : params,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["households"] }),
        queryClient.invalidateQueries({ queryKey: ["invitations", household.id] }),
      ]);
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
      <Dialog
        open
        onClose={onClose}
        title="メンバー"
        actions={
          <Button variant="ghost" onClick={onClose}>
            閉じる
          </Button>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <Avatar name={member.displayName} />
            <span className="text-base font-bold text-ink">{member.displayName}</span>
          </div>
          {isOwner(member.role) && (
            <p className="m-0 text-sm text-ink-sub">
              世帯のオーナーです。すべての在庫とメンバーを管理できます。
            </p>
          )}
          {!isOwner(household.myRole) && !isOwner(member.role) && (
            <>
              <p className="m-0 text-base text-ink">{roleLabel(member.role)}</p>
              <p className="m-0 text-sm text-ink-sub">
                権限の変更やメンバーの削除はオーナーのみ行えます。
              </p>
            </>
          )}
          {editable && (
            <>
              <RadioGroup
                label="権限"
                disabled={pending}
                value={member.role as GrantableRole}
                onChange={(role) => void changeRole(role)}
                options={GRANTABLE_ROLES.map((role) => ({
                  value: role,
                  label: roleLabel(role),
                  description: roleDescription(role),
                }))}
              />
              <Button variant="danger" disabled={pending} onClick={() => setConfirming(true)}>
                世帯から外す
              </Button>
            </>
          )}
        </div>
      </Dialog>
      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title="世帯から外す"
        description={`${member.displayName} さんを世帯から外しますか? 共有はすぐに解除されます。`}
        actions={
          <>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              やめる
            </Button>
            <Button variant="danger" onClick={() => void remove()}>
              外す
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-1">
          <Checkbox
            checked={revokeInvitations}
            onCheckedChange={setRevokeInvitations}
            label="有効な招待コードもすべて失効させる"
          />
          <p className="m-0 text-sm text-ink-sub">
            外した人が手元の招待コードで再び参加できないようにします。まだ使っていない招待コードも使えなくなります。
          </p>
        </div>
      </Dialog>
    </>
  );
}

export function MemberDialog({ open, onClose, ...body }: Props) {
  return open ? <MemberBody {...body} onClose={onClose} /> : null;
}
