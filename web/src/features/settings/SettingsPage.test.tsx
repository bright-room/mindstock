import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Api } from "../../api/client";
import { AppContextProvider } from "../../app/AppProviders";
import type { Auth } from "../../app/auth";
import { showNotice } from "../../app/notice";
import { SettingsPage } from "./SettingsPage";

vi.mock("../../app/notice", () => ({ showNotice: vi.fn() }));

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const members = [
  { residentId: "r1", displayName: "たろう", role: "owner" },
  { residentId: "r2", displayName: "はなこ", role: "viewer" },
];

function household(myRole: string) {
  return { id: "h1", name: "わたしの家", myRole, members };
}

type Mock = ReturnType<typeof vi.fn>;

function setup(options: { myRole: string; me?: string; patch?: Mock; post?: Mock }) {
  const me = options.me ?? "r1";
  const get = vi.fn().mockImplementation(async (path: string) =>
    path === "/api/households"
      ? {
          data: {
            households: [
              household(options.myRole),
              { id: "h2", name: "実家", myRole: "member", members },
            ],
          },
        }
      : {
          data: {
            status: "registered",
            resident: {
              id: me,
              displayName: me === "r1" ? "たろう" : "はなこ",
            },
          },
        },
  );
  const patch = options.patch ?? vi.fn().mockResolvedValue({ data: {} });
  const post = options.post ?? vi.fn().mockResolvedValue({});
  const api = { GET: get, PATCH: patch, POST: post } as unknown as Api;
  const auth = {
    signOut: vi.fn().mockResolvedValue(undefined),
    getToken: vi.fn().mockResolvedValue("t"),
  } as unknown as Auth;
  const onSignedOut = vi.fn();
  const onOpenProductMaster = vi.fn();
  const onOpenArchived = vi.fn();
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  render(
    <QueryClientProvider client={queryClient}>
      <AppContextProvider api={api} auth={auth}>
        <SettingsPage
          onSignedOut={onSignedOut}
          onOpenProductMaster={onOpenProductMaster}
          onOpenArchived={onOpenArchived}
        />
      </AppContextProvider>
    </QueryClientProvider>,
  );
  return { patch, post, auth, onSignedOut, onOpenProductMaster, onOpenArchived, invalidate };
}

describe("SettingsPage", () => {
  it("オーナーには世帯名変更が出て退出は出ない。メンバー一覧に「あなた」が付く", async () => {
    setup({ myRole: "owner" });
    expect(await screen.findByRole("button", { name: "世帯名を変更" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "この世帯から退出" })).toBeNull();
    expect(screen.getByText("2人で共有")).toBeTruthy();
    expect(screen.getByText("あなた")).toBeTruthy();
    expect(screen.queryByText(/家族の招待はオーナー/)).toBeNull();
  });

  it("viewer には世帯名変更が出ず、退出と招待の注記(オーナー名入り)が出る", async () => {
    setup({ myRole: "viewer", me: "r2" });
    expect(await screen.findByRole("button", { name: "この世帯から退出" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "世帯名を変更" })).toBeNull();
    expect(screen.getByText("家族の招待はオーナー(たろう)が行えます。")).toBeTruthy();
  });

  it("オーナーにだけ「家族を招待」が出る", async () => {
    setup({ myRole: "owner" });
    expect(await screen.findByRole("button", { name: "家族を招待" })).toBeTruthy();
    cleanup();
    setup({ myRole: "viewer", me: "r2" });
    await screen.findByRole("button", { name: "この世帯から退出" });
    expect(screen.queryByRole("button", { name: "家族を招待" })).toBeNull();
  });

  it("オーナーにだけ「商品マスタを編集」が出て、押すと商品マスタを開く", async () => {
    const { onOpenProductMaster } = setup({ myRole: "owner" });
    await userEvent.click(await screen.findByRole("button", { name: /商品マスタを編集/ }));
    expect(screen.getByText("画像・単位・最低在庫の設定／商品のアーカイブ")).toBeTruthy();
    expect(onOpenProductMaster).toHaveBeenCalled();
    cleanup();
    setup({ myRole: "viewer", me: "r2" });
    await screen.findByRole("button", { name: "この世帯から退出" });
    expect(screen.queryByRole("button", { name: /商品マスタを編集/ })).toBeNull();
  });

  it("viewer にも「アーカイブした商品」が出て、押すとアーカイブ済み一覧を開く", async () => {
    const { onOpenArchived } = setup({ myRole: "viewer", me: "r2" });
    await userEvent.click(await screen.findByRole("button", { name: /アーカイブした商品/ }));
    expect(screen.getByText("使うのをやめた商品の確認・復元")).toBeTruthy();
    expect(onOpenArchived).toHaveBeenCalled();
  });

  it("メンバー行を押すとメンバーのダイアログが開く", async () => {
    setup({ myRole: "owner" });
    await userEvent.click(await screen.findByRole("button", { name: /はなこ/ }));
    expect(screen.getByRole("heading", { name: "メンバー" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "世帯から外す" })).toBeTruthy();
  });

  it("世帯名を変更すると trim 済みで PATCH し、世帯一覧を無効化する", async () => {
    const { patch, invalidate } = setup({ myRole: "owner" });
    await userEvent.click(await screen.findByRole("button", { name: "世帯名を変更" }));
    const input = screen.getByLabelText("世帯名");
    await userEvent.clear(input);
    await userEvent.type(input, "  新しい家  ");
    await userEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith("/api/households/{householdId}", {
        params: { path: { householdId: "h1" } },
        body: { name: "新しい家" },
      }),
    );
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["households"] }));
  });

  it("世帯名の変更が 404 なら世帯一覧を無効化する", async () => {
    const patch = vi.fn().mockRejectedValue(new ApiError(404, "not_found", "gone"));
    const { invalidate } = setup({ myRole: "owner", patch });
    await userEvent.click(await screen.findByRole("button", { name: "世帯名を変更" }));
    await userEvent.type(screen.getByLabelText("世帯名"), "あ");
    await userEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["households"] }));
  });

  it("表示名を変更すると PATCH し、セッションを無効化する", async () => {
    const { patch, invalidate } = setup({ myRole: "owner" });
    await userEvent.click(await screen.findByRole("button", { name: "表示名を変更" }));
    const input = screen.getByLabelText("表示名");
    await userEvent.clear(input);
    await userEvent.type(input, "ジロー");
    await userEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith("/api/residents/me", {
        body: { displayName: "ジロー" },
      }),
    );
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["session"] }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["households"] });
  });

  it("退出を確認すると POST leave し、世帯一覧を無効化して通知する", async () => {
    const { post, invalidate } = setup({ myRole: "viewer", me: "r2" });
    await userEvent.click(await screen.findByRole("button", { name: "この世帯から退出" }));
    expect(screen.getByText("この世帯から退出しますか? 在庫の共有が解除されます。")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "退出する" }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/api/households/{householdId}/leave", {
        params: { path: { householdId: "h1" } },
      }),
    );
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["households"] }));
    expect(showNotice).toHaveBeenCalledWith("世帯から退出しました");
  });

  it("退出が 404 でも世帯一覧を無効化する", async () => {
    const post = vi.fn().mockRejectedValue(new ApiError(404, "not_found", "gone"));
    const { invalidate } = setup({ myRole: "viewer", me: "r2", post });
    await userEvent.click(await screen.findByRole("button", { name: "この世帯から退出" }));
    await userEvent.click(screen.getByRole("button", { name: "退出する" }));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["households"] }));
  });

  it("退出が 404 なら既に退出済みとして通知する", async () => {
    const post = vi.fn().mockRejectedValue(new ApiError(404, "not_found", "gone"));
    setup({ myRole: "viewer", me: "r2", post });
    await userEvent.click(await screen.findByRole("button", { name: "この世帯から退出" }));
    await userEvent.click(screen.getByRole("button", { name: "退出する" }));
    await waitFor(() => expect(showNotice).toHaveBeenCalledWith("世帯から退出しました"));
    expect(showNotice).not.toHaveBeenCalledWith("退出できませんでした");
  });

  it("退出が 404 以外で失敗したら失敗を通知する", async () => {
    const post = vi.fn().mockRejectedValue(new ApiError(500, "internal", "boom"));
    setup({ myRole: "viewer", me: "r2", post });
    await userEvent.click(await screen.findByRole("button", { name: "この世帯から退出" }));
    await userEvent.click(screen.getByRole("button", { name: "退出する" }));
    await waitFor(() => expect(showNotice).toHaveBeenCalledWith("退出できませんでした"));
  });


  it("切り替えで別の世帯を選ぶと保存 ID が変わる", async () => {
    setup({ myRole: "owner" });
    await userEvent.click(await screen.findByRole("button", { name: "切り替え" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("世帯を切り替え")).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: /実家/ }));
    expect(localStorage.getItem("mindstock.active_household.v1")).toBe("h2");
  });

  it("ログアウトで signOut を呼び onSignedOut へ", async () => {
    const { auth, onSignedOut } = setup({ myRole: "owner" });
    await userEvent.click(await screen.findByRole("button", { name: "ログアウト" }));
    await waitFor(() => expect(onSignedOut).toHaveBeenCalled());
    expect(auth.signOut).toHaveBeenCalled();
  });

  it("ログアウトに失敗したら通知し、onSignedOut へは進まない", async () => {
    const { auth, onSignedOut } = setup({ myRole: "owner" });
    vi.mocked(auth.signOut).mockRejectedValueOnce(new Error("storage"));
    await userEvent.click(await screen.findByRole("button", { name: "ログアウト" }));
    await waitFor(() => expect(showNotice).toHaveBeenCalledWith("ログアウトできませんでした"));
    expect(onSignedOut).not.toHaveBeenCalled();
  });
});
