import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Api } from "../../api/client";
import { AppContextProvider } from "../../app/AppProviders";
import type { Auth } from "../../app/auth";
import { ProductDetailPage } from "./ProductDetailPage";

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const tea = {
  product: { id: "p1", householdId: "h1", name: "緑茶 500ml", unit: "個", minimumStock: 2 },
  quantity: 5,
  status: "ok",
  wanted: false,
  need: "none",
  shortage: 0,
  forecastDays: 12,
};

const movements = [
  {
    id: 2,
    kind: "consumption",
    quantity: 1,
    effectiveQuantity: 1,
    occurredAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    actor: { residentId: "r1", displayName: "たろう" },
    note: "朝食",
  },
  {
    id: 1,
    kind: "replenishment",
    quantity: 6,
    effectiveQuantity: 4,
    occurredAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
    actor: { residentId: "r2", displayName: "はなこ" },
    note: "",
    correction: { quantity: 4, reason: "数え間違い" },
  },
];

function setup(
  opts: { role?: string; productId?: string; movements?: unknown[]; quantity?: number; need?: string } = {},
) {
  const role = opts.role ?? "owner";
  const households = [{ id: "h1", name: "わたしの家", myRole: role, members: [] }];
  const get = vi.fn().mockImplementation(async (path: string) => {
    if (path === "/api/households") {
      return { data: { households } };
    }
    if (path === "/api/households/{householdId}/stocks") {
      return { data: { stocks: [
            {
              ...tea,
              quantity: opts.quantity ?? tea.quantity,
              need: opts.need ?? tea.need,
              wanted: opts.need === "wanted",
            },
          ] } };
    }
    if (path === "/api/products/{productId}/movements") {
      return { data: { movements: opts.movements ?? movements } };
    }
    return { data: { status: "registered", resident: { id: "r1", displayName: "たろう" } } };
  });
  const onBack = vi.fn();
  const post = vi.fn().mockResolvedValue({});
  const put = vi.fn().mockResolvedValue({});
  const api = { GET: get, POST: post, PUT: put } as unknown as Api;
  const auth = { getToken: vi.fn().mockResolvedValue("t") } as unknown as Auth;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AppContextProvider api={api} auth={auth}>
        <ProductDetailPage householdId="h1" productId={opts.productId ?? "p1"} onBack={onBack} />
      </AppContextProvider>
    </QueryClientProvider>,
  );
  return { get, post, put, onBack };
}

// 世帯一覧(権限の元)の取得と反映を待つ。権限が無いことの確認が空振りしないようにする
async function settled(get: ReturnType<typeof vi.fn>) {
  await waitFor(() => expect(get).toHaveBeenCalledWith("/api/households"));
  await act(async () => {});
}

describe("ProductDetailPage", () => {
  it("数量・状態・最低在庫・予測と履歴を出す", async () => {
    setup();
    expect(await screen.findByText("緑茶 500ml")).toBeTruthy();
    expect(screen.getByText("5個")).toBeTruthy();
    expect(screen.getByText("在庫あり")).toBeTruthy();
    expect(screen.getByText("最低在庫 2個")).toBeTruthy();
    expect(screen.getByText(/あと約12日/)).toBeTruthy();
    expect(await screen.findByText("朝食")).toBeTruthy();
    expect(screen.getByText(/たろう/)).toBeTruthy();
    expect(screen.getByText(/2時間前/)).toBeTruthy();
    expect(screen.getByText(/3日前/)).toBeTruthy();
    // 履歴の種別ラベルと操作ボタンの両方に出る
    expect(screen.getAllByText("消費")).toHaveLength(2);
    expect(screen.getAllByText("補充")).toHaveLength(2);
  });

  it("訂正済みの行は元の数量と「訂正済」・理由を出す", async () => {
    setup();
    expect(await screen.findByText("訂正済")).toBeTruthy();
    expect(screen.getByText("訂正理由: 数え間違い")).toBeTruthy();
    expect(screen.getByText("6個").tagName).toBe("S");
  });

  it("履歴が 0 件なら案内を出す", async () => {
    setup({ movements: [] });
    expect(await screen.findByText("まだ履歴がありません")).toBeTruthy();
  });

  it("owner / member は補充・消費・訂正ボタンを持つ", async () => {
    setup({ role: "member" });
    // 権限は世帯一覧の取得後に決まる
    expect(await screen.findByRole("button", { name: "補充" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "消費" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "訂正" })).toHaveLength(2);
  });

  it("補充・消費ボタンでシートが開き、訂正ボタンで対象の行の訂正ダイアログが開く", async () => {
    const user = userEvent.setup();
    setup({ role: "member" });
    await user.click(await screen.findByRole("button", { name: "補充" }));
    expect(await screen.findByText("補充する")).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByText("補充する")).toBeNull());
    await user.click(screen.getByRole("button", { name: "消費" }));
    expect(await screen.findByText("消費する")).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByText("消費する")).toBeNull());
    // 2 行目(id 1)は訂正済みで実効数量 4
    await user.click(screen.getAllByRole("button", { name: "訂正" })[1]);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("数量を訂正")).toBeTruthy();
    expect(within(dialog).getByText("4")).toBeTruthy();
  });

  it("viewer は補充・消費・訂正ボタンが無い", async () => {
    const { get } = setup({ role: "viewer" });
    await screen.findByText("朝食");
    await settled(get);
    expect(screen.queryByRole("button", { name: "補充" })).toBeNull();
    expect(screen.queryByRole("button", { name: "消費" })).toBeNull();
    expect(screen.queryByRole("button", { name: "訂正" })).toBeNull();
  });

  it("歯車は owner だけで、押すと設定ダイアログが開く", async () => {
    setup({ role: "owner" });
    await userEvent.click(await screen.findByRole("button", { name: "商品の設定" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("設定ダイアログに在庫数が渡り、在庫 0 でアーカイブすると一覧へ戻る", async () => {
    const { post, onBack } = setup({ role: "owner", quantity: 0 });
    await userEvent.click(await screen.findByRole("button", { name: "商品の設定" }));
    await userEvent.click(await screen.findByRole("button", { name: "この商品をアーカイブ" }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/api/products/{productId}/archive", {
        params: { path: { productId: "p1" } },
      }),
    );
    await waitFor(() => expect(onBack).toHaveBeenCalled());
  });

  it("在庫が残っていると設定ダイアログのアーカイブは押せない", async () => {
    setup({ role: "owner" });
    await userEvent.click(await screen.findByRole("button", { name: "商品の設定" }));
    expect(
      (screen.getByRole("button", { name: "この商品をアーカイブ" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("member には歯車が無い", async () => {
    const { get } = setup({ role: "member" });
    await screen.findByText("緑茶 500ml");
    await settled(get);
    expect(screen.queryByRole("button", { name: "商品の設定" })).toBeNull();
  });

  it("一覧に無い商品は見つからない表示と戻るボタン", async () => {
    const { onBack } = setup({ productId: "nope" });
    expect(await screen.findByText("商品が見つかりませんでした")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "戻る" }));
    expect(onBack).toHaveBeenCalled();
  });

  it("need=shortage は案内文だけで切り替えボタンは無い", async () => {
    setup({ need: "shortage" });
    expect(await screen.findByText("在庫が少ないため、買い物リストに表示中です")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "買い物リストに入れる" })).toBeNull();
    expect(screen.queryByRole("button", { name: "買い物リストから外す" })).toBeNull();
  });

  it("need=none で「買い物リストに入れる」を押すと wanted:true を PUT", async () => {
    const { put } = setup({ need: "none" });
    await userEvent.click(await screen.findByRole("button", { name: "買い物リストに入れる" }));
    await waitFor(() =>
      expect(put).toHaveBeenCalledWith("/api/products/{productId}/wanted", {
        params: { path: { productId: "p1" } },
        body: { wanted: true },
      }),
    );
  });

  it("need=wanted で「買い物リストから外す」を押すと wanted:false を PUT", async () => {
    const { put } = setup({ need: "wanted" });
    await userEvent.click(await screen.findByRole("button", { name: "買い物リストから外す" }));
    await waitFor(() =>
      expect(put).toHaveBeenCalledWith("/api/products/{productId}/wanted", {
        params: { path: { productId: "p1" } },
        body: { wanted: false },
      }),
    );
  });

  it("viewer には切り替えボタンが無いが need=shortage の案内は出る", async () => {
    const { get } = setup({ role: "viewer", need: "none" });
    await settled(get);
    expect(screen.queryByRole("button", { name: "買い物リストに入れる" })).toBeNull();
    cleanup();
    const second = setup({ role: "viewer", need: "shortage" });
    await settled(second.get);
    expect(screen.getByText("在庫が少ないため、買い物リストに表示中です")).toBeTruthy();
  });
});
