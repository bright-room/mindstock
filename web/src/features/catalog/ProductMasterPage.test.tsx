import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Api } from "../../api/client";
import { AppContextProvider } from "../../app/AppProviders";
import type { Auth } from "../../app/auth";
import { useActiveHousehold } from "../household/activeHousehold";
import { ProductMasterPage } from "./ProductMasterPage";

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const households = [
  { id: "h1", name: "わたしの家", myRole: "owner", members: [] },
  { id: "h2", name: "実家", myRole: "owner", members: [] },
];

const tea = { id: "p1", householdId: "h1", name: "緑茶 500ml", unit: "個", minimumStock: 2 };
const tissue = { id: "p2", householdId: "h1", name: "ティッシュ", unit: "箱", minimumStock: 1 };
const rice = { id: "p3", householdId: "h2", name: "お米", unit: "袋", minimumStock: 1 };

function SwitchToH2() {
  const { setActive } = useActiveHousehold();
  return <button onClick={() => setActive("h2")}>h2へ</button>;
}

type GetInit = { params?: { path?: { householdId?: string } } };

function setup(productsByHousehold: Record<string, unknown[]>, failProducts: boolean | "pending" = false) {
  const get = vi.fn().mockImplementation(async (path: string, init?: GetInit) => {
    if (path === "/api/households") {
      return { data: { households } };
    }
    if (path === "/api/households/{householdId}/products") {
      if (failProducts === "pending") {
        return new Promise(() => {});
      }
      if (failProducts) {
        throw new Error("network");
      }
      const id = init?.params?.path?.householdId ?? "";
      return { data: { products: productsByHousehold[id] ?? [] } };
    }
    return { data: { status: "registered", resident: { id: "r1", displayName: "たろう" } } };
  });
  const onAddProduct = vi.fn();
  const api = { GET: get } as unknown as Api;
  const auth = { getToken: vi.fn().mockResolvedValue("t") } as unknown as Auth;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AppContextProvider api={api} auth={auth}>
        <SwitchToH2 />
        <ProductMasterPage onBack={vi.fn()} onAddProduct={onAddProduct} />
      </AppContextProvider>
    </QueryClientProvider>,
  );
  return { get, onAddProduct };
}

describe("ProductMasterPage", () => {
  it("imageUrl があればサムネイル、無ければ商品名の頭文字を出す", async () => {
    setup({ h1: [{ ...tea, imageUrl: "https://img.example/p1.jpg" }, tissue] });
    const img = await screen.findByRole("img", { name: "緑茶 500mlの画像" });
    expect(img.getAttribute("src")).toBe("https://img.example/p1.jpg");
    expect(screen.getByText("テ")).toBeTruthy();
  });

  it("見出し・副題・説明と、商品名と「単位 · 最低在庫」の行を出す", async () => {
    setup({ h1: [tea, tissue] });
    expect(await screen.findByText("緑茶 500ml")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "商品マスタ" })).toBeTruthy();
    expect(screen.getByText("わたしの家 · 2品目")).toBeTruthy();
    expect(
      screen.getByText("各商品の単位と最低在庫を設定できます。タップして編集。"),
    ).toBeTruthy();
    expect(screen.getByText("単位: 個 · 最低在庫 2個")).toBeTruthy();
    expect(screen.getByText("単位: 箱 · 最低在庫 1箱")).toBeTruthy();
  });

  it("0 件なら案内を出す", async () => {
    setup({ h1: [] });
    expect(await screen.findByText("まだ商品がありません")).toBeTruthy();
    expect(
      screen.getByText("「商品を追加」から大元のマスタを選んで採用しましょう。"),
    ).toBeTruthy();
    expect(screen.getByText("わたしの家 · 0品目")).toBeTruthy();
  });

  it("取得に失敗したら空案内ではなく「読み込めませんでした」と再試行を出す", async () => {
    const { get } = setup({}, true);
    expect(await screen.findByText("読み込めませんでした")).toBeTruthy();
    expect(screen.queryByText("まだ商品がありません")).toBeNull();
    expect(screen.queryByText(/品目/)).toBeNull();
    const before = get.mock.calls.filter(([p]) => p === "/api/households/{householdId}/products");
    await userEvent.click(screen.getByRole("button", { name: "再試行" }));
    await waitFor(() =>
      expect(
        get.mock.calls.filter(([p]) => p === "/api/households/{householdId}/products").length,
      ).toBeGreaterThan(before.length),
    );
  });

  it("読み込み中は「0品目」を出さない", async () => {
    setup({}, "pending");
    await screen.findByRole("progressbar");
    expect(screen.queryByText(/品目/)).toBeNull();
    expect(screen.queryByText("まだ商品がありません")).toBeNull();
  });

  it("「商品を追加」で onAddProduct を呼ぶ", async () => {
    const { onAddProduct } = setup({ h1: [tea] });
    await userEvent.click(await screen.findByRole("button", { name: "商品を追加" }));
    expect(onAddProduct).toHaveBeenCalled();
  });

  it("行を押すと設定ダイアログが開く", async () => {
    setup({ h1: [tea] });
    await userEvent.click(await screen.findByText("緑茶 500ml"));
    expect(await screen.findByText("商品マスタの編集")).toBeTruthy();
    expect((screen.getByLabelText("商品名") as HTMLInputElement).value).toBe("緑茶 500ml");
  });

  it("アクティブ世帯を切り替えると、切替後の世帯の商品だけが出る", async () => {
    const { get } = setup({ h1: [tea], h2: [rice] });
    expect(await screen.findByText("緑茶 500ml")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "h2へ" }));

    expect(await screen.findByText("お米")).toBeTruthy();
    expect(screen.queryByText("緑茶 500ml")).toBeNull();
    expect(screen.getByText("実家 · 1品目")).toBeTruthy();
    await waitFor(() =>
      expect(get).toHaveBeenCalledWith("/api/households/{householdId}/products", {
        params: { path: { householdId: "h2" } },
      }),
    );
  });
});
