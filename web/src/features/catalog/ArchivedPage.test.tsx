import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Api } from "../../api/client";
import { AppContextProvider } from "../../app/AppProviders";
import type { Auth } from "../../app/auth";
import { showNotice } from "../../app/notice";
import { ArchivedPage } from "./ArchivedPage";

vi.mock("../../app/notice", () => ({ showNotice: vi.fn() }));

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const tea = {
  id: "p1",
  householdId: "h1",
  name: "緑茶 500ml",
  unit: "個",
  minimumStock: 2,
  status: "archived",
};

type Options = {
  role?: string;
  products?: unknown[];
  fail?: boolean;
  post?: ReturnType<typeof vi.fn>;
};

function setup(opts: Options = {}) {
  const households = [{ id: "h1", name: "わたしの家", myRole: opts.role ?? "owner", members: [] }];
  const get = vi.fn().mockImplementation(async (path: string) => {
    if (path === "/api/households") {
      return { data: { households } };
    }
    if (path === "/api/households/{householdId}/products") {
      if (opts.fail === true) {
        throw new Error("network");
      }
      return { data: { products: opts.products ?? [tea] } };
    }
    return { data: { status: "registered", resident: { id: "r1", displayName: "たろう" } } };
  });
  const post = opts.post ?? vi.fn().mockResolvedValue({});
  const onBack = vi.fn();
  const api = { GET: get, POST: post } as unknown as Api;
  const auth = { getToken: vi.fn().mockResolvedValue("t") } as unknown as Auth;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  render(
    <QueryClientProvider client={client}>
      <AppContextProvider api={api} auth={auth}>
        <ArchivedPage householdId="h1" onBack={onBack} />
      </AppContextProvider>
    </QueryClientProvider>,
  );
  return { get, post, onBack, invalidate };
}

describe("ArchivedPage", () => {
  it("status=archived で取得し、見出し・件数・行を出す", async () => {
    const { get } = setup({
      products: [tea, { ...tea, id: "p2", name: "ティッシュ", unit: "箱" }],
    });
    expect(await screen.findByText("緑茶 500ml")).toBeTruthy();
    expect(get).toHaveBeenCalledWith("/api/households/{householdId}/products", {
      params: { path: { householdId: "h1" }, query: { status: "archived" } },
    });
    expect(screen.getByRole("heading", { name: "アーカイブした商品" })).toBeTruthy();
    expect(await screen.findByText("わたしの家 · 2件")).toBeTruthy();
    expect(screen.getByText("単位: 個 · 最低 2個")).toBeTruthy();
    expect(screen.getByText("単位: 箱 · 最低 2箱")).toBeTruthy();
  });

  it("owner は「在庫に戻す」で unarchive を POST し、通知して在庫とアーカイブ一覧を取り直す", async () => {
    const { post, invalidate } = setup();
    expect(await screen.findByText(/また必要になったら「在庫に戻す」/)).toBeTruthy();
    await userEvent.click(await screen.findByRole("button", { name: "在庫に戻す" }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/api/products/{productId}/unarchive", {
        params: { path: { productId: "p1" } },
      }),
    );
    await waitFor(() => expect(showNotice).toHaveBeenCalledWith("在庫に戻しました"));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["stocks", "h1"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["products", "h1", "archived"] });
  });

  it.each(["member", "viewer"])("%s には復元ボタンが無く、オーナー向けの案内を出す", async (role) => {
    setup({ role });
    await screen.findByText("緑茶 500ml");
    expect(screen.getByText(/在庫に戻せるのはオーナーです/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "在庫に戻す" })).toBeNull();
  });

  it("0 件なら空状態を出す", async () => {
    setup({ products: [] });
    expect(await screen.findByText("アーカイブした商品はありません")).toBeTruthy();
    expect(screen.getByText("商品の設定からアーカイブすると、ここに集まります。")).toBeTruthy();
  });

  it("取得に失敗したら空状態ではなく「読み込めませんでした」を出す", async () => {
    setup({ fail: true });
    expect(await screen.findByText("読み込めませんでした")).toBeTruthy();
    expect(screen.queryByText("アーカイブした商品はありません")).toBeNull();
  });

  it("戻るボタンで onBack を呼ぶ", async () => {
    const { onBack } = setup();
    await userEvent.click(await screen.findByRole("button", { name: "設定へ" }));
    expect(onBack).toHaveBeenCalled();
  });
});
