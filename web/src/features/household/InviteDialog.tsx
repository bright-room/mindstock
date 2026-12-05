import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "../../api/client";
import type { components } from "../../api/schema.gen";
import { useApp } from "../../app/AppProviders";
import { showNotice } from "../../app/notice";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { ErrorState } from "../../ui/ErrorState";
import { RadioGroup } from "../../ui/RadioGroup";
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
    <Dialog
      open
      onClose={onClose}
      title="家族を招待"
      description={`「${household.name}」に招待して、在庫を一緒に管理しましょう。コードを送るだけです。`}
      actions={
        <Button variant="ghost" onClick={onClose}>
          閉じる
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <RadioGroup
          label="参加したときの権限"
          value={role}
          onChange={setRole}
          options={GRANTABLE_ROLES.map((value) => ({
            value,
            label: roleLabel(value),
            description: roleDescription(value),
          }))}
        />
        <Button disabled={pending} onClick={() => void issue()}>
          {list.length === 0 ? "招待コードを発行" : "新しいコード"}
        </Button>
        {invitations.isError && (
          <ErrorState
            message="招待コードを読み込めませんでした"
            onRetry={() => void invitations.refetch()}
            retrying={invitations.isRefetching}
          />
        )}
        {invitations.isSuccess && list.length === 0 && (
          <p className="m-0 text-sm text-ink-sub">まだ招待コードがありません</p>
        )}
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {list.map((invitation) => (
            <li key={invitation.code} className="flex flex-col gap-1 rounded-row bg-tint p-4">
              <span className="font-mono text-2xl font-bold tracking-[0.2em] text-ink">
                {invitation.code}
              </span>
              <span className="text-[13px] text-ink-sub">{roleLabel(invitation.role)}</span>
              <span className="text-[13px] text-ink-sub">何度でも使えます</span>
              <div className="mt-1 flex gap-2">
                <Button variant="secondary" size="sm" onClick={() => void copy(invitation.code)}>
                  コードをコピー
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={pending}
                  onClick={() => void revoke(invitation.code)}
                >
                  失効する
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}

export function InviteDialog({ open, onClose, ...body }: Props) {
  return open ? <InviteBody {...body} onClose={onClose} /> : null;
}
