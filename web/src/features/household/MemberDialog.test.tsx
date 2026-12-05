import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Api } from "../../api/client";
import { AppContextProvider } from "../../app/AppProviders";
import type { Auth } from "../../app/auth";
import { showNotice } from "../../app/notice";
import type { Household } from "./activeHousehold";
import { MemberDialog } from "./MemberDialog";

vi.mock("../../app/notice", () => ({ showNotice: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const owner = { residentId: "r1", displayName: "たろう", role: "owner" as const };
const hanako = { residentId: "r2", displayName: "はなこ", role: "member" as const };

function household(myRole: Household["myRole"]): Household {
  return { id: "h1", name: "わたしの家", myRole, members: [owner, hanako] };
}

type Mock = ReturnType<typeof vi.fn>;

function setup(options: {
  myRole: Household["myRole"];
  member: Household["members"][number];
  patch?: Mock;
  del?: Mock;
}) {
  const patch = options.patch ?? vi.fn().mockResolvedValue({ data: {} });
  const del = options.del ?? vi.fn().mockResolvedValue({});
  const api = { PATCH: patch, DELETE: del } as unknown as Api;
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <AppContextProvider api={api} auth={{} as Auth}>
        <MemberDialog
          open
          household={household(options.myRole)}
          member={options.member}
          onClose={onClose}
        />
      </AppContextProvider>
    </QueryClientProvider>,
  );
  return { patch, del, invalidate, onClose };
}

const path = { params: { path: { householdId: "h1", residentId: "r2" } } };

describe("MemberDialog", () => {
  it("オーナーが member を閲覧のみに変更すると PATCH し、世帯一覧を無効化する", async () => {
    const { patch, invalidate } = setup({ myRole: "owner", member: hanako });
    await userEvent.click(screen.getByRole("radio", { name: /閲覧のみ/ }));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith("/api/households/{householdId}/members/{residentId}", {
        ...path,
        body: { role: "viewer" },
      }),
    );
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["households"] }));
  });

  it("対象がオーナーなら注記だけで、役割の選択肢も「世帯から外す」も出ない", () => {
    setup({ myRole: "owner", member: owner });
    expect(
      screen.getByText("世帯のオーナーです。すべての在庫とメンバーを管理できます。"),
    ).toBeTruthy();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByRole("button", { name: "世帯から外す" })).toBeNull();
  });

  it("自分がオーナーでなければ役割を表示し、変更はオーナーのみの注記を出す", () => {
    setup({ myRole: "viewer", member: hanako });
    expect(screen.getByText("編集できる")).toBeTruthy();
    expect(screen.getByText("権限の変更やメンバーの削除はオーナーのみ行えます。")).toBeTruthy();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByRole("button", { name: "世帯から外す" })).toBeNull();
  });

  it("外すを確認すると、既定では招待の失効も指定して DELETE し、世帯一覧と招待一覧を無効化して閉じる", async () => {
    const { del, invalidate, onClose } = setup({ myRole: "owner", member: hanako });
    await userEvent.click(screen.getByRole("button", { name: "世帯から外す" }));
    expect(
      screen.getByText("はなこ さんを世帯から外しますか? 共有はすぐに解除されます。"),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("checkbox", { name: "有効な招待コードもすべて失効させる" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    await userEvent.click(screen.getByRole("button", { name: "外す" }));
    await waitFor(() =>
      expect(del).toHaveBeenCalledWith("/api/households/{householdId}/members/{residentId}", {
        params: { ...path.params, query: { revokeInvitations: true } },
      }),
    );
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["households"] }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["invitations", "h1"] });
    expect(onClose).toHaveBeenCalled();
  });

  it("招待の失効を外すと、招待を残したまま DELETE する", async () => {
    const { del } = setup({ myRole: "owner", member: hanako });
    await userEvent.click(screen.getByRole("button", { name: "世帯から外す" }));
    await userEvent.click(
      screen.getByRole("checkbox", { name: "有効な招待コードもすべて失効させる" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "外す" }));
    await waitFor(() =>
      expect(del).toHaveBeenCalledWith("/api/households/{householdId}/members/{residentId}", path),
    );
  });

  it("確認で「やめる」なら DELETE しない", async () => {
    const { del } = setup({ myRole: "owner", member: hanako });
    await userEvent.click(screen.getByRole("button", { name: "世帯から外す" }));
    await userEvent.click(screen.getByRole("button", { name: "やめる" }));
    expect(del).not.toHaveBeenCalled();
  });

  it("権限変更が 409 ならオーナー向けの文言を通知する", async () => {
    const patch = vi.fn().mockRejectedValue(new ApiError(409, "conflict", "x"));
    setup({ myRole: "owner", member: hanako, patch });
    await userEvent.click(screen.getByRole("radio", { name: /閲覧のみ/ }));
    await waitFor(() =>
      expect(showNotice).toHaveBeenCalledWith("オーナーの権限は変更できません。"),
    );
  });

  it("除外が 409 なら「オーナーは外せません。」を通知する", async () => {
    const del = vi.fn().mockRejectedValue(new ApiError(409, "conflict", "x"));
    setup({ myRole: "owner", member: hanako, del });
    await userEvent.click(screen.getByRole("button", { name: "世帯から外す" }));
    await userEvent.click(screen.getByRole("button", { name: "外す" }));
    await waitFor(() => expect(showNotice).toHaveBeenCalledWith("オーナーは外せません。"));
  });

  it("404 なら世帯一覧を無効化する", async () => {
    const patch = vi.fn().mockRejectedValue(new ApiError(404, "not_found", "gone"));
    const { invalidate } = setup({ myRole: "owner", member: hanako, patch });
    await userEvent.click(screen.getByRole("radio", { name: /閲覧のみ/ }));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["households"] }));
  });
});
