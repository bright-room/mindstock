import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Api } from "../../api/client";
import { AppContextProvider } from "../../app/AppProviders";
import type { Auth } from "../../app/auth";
import { StockHomePage } from "./StockHomePage";

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const households = [
  { id: "h1", name: "わたしの家", myRole: "owner", members: [] },
  { id: "h2", name: "実家", myRole: "viewer", members: [] },
];

const tea = {
  product: {
    id: "p1",
    householdId: "h1",
    name: "緑茶 500ml",
    unit: "個",
    minimumStock: 2,
  },
  quantity: 0,
  status: "out",
  wanted: false,
  need: "shortage",
};
const tissue = {
  product: {
    id: "p2",
    householdId: "h1",
    name: "ティッシュ",
    unit: "箱",
    minimumStock: 1,
  },
  quantity: 8,
  status: "ok",
  wanted: false,
  need: "none",
  forecastDays: 15,
};
const rice = {
  product: {
    id: "p3",
    householdId: "h2",
    name: "お米",
    unit: "袋",
    minimumStock: 1,
  },
  quantity: 3,
  status: "ok",
  wanted: false,
  need: "none",
};

type GetInit = { params?: { path?: { householdId?: string } } };

function setup(
  householdId = "h1",
  opts: { fail?: boolean; stocks?: unknown[] } = {},
) {
  const get = vi.fn().mockImplementation(async (path: string, init?: GetInit) => {
    if (path === "/api/households") {
      return { data: { households } };
    }
    if (path === "/api/households/{householdId}/stocks") {
      if (opts.fail) {
        throw new Error("network");
      }
      const id = init?.params?.path?.householdId;
      return { data: { stocks: id === "h2" ? [rice] : (opts.stocks ?? [tea, tissue]) } };
    }
    return {
      data: {
        status: "registered",
        resident: { id: "r1", displayName: "たろう" },
      },
    };
  });
  const onOpenProduct = vi.fn();
  const onAddProduct = vi.fn();
  const onOpenShopping = vi.fn();
  const api = { GET: get } as unknown as Api;
  const auth = { getToken: vi.fn().mockResolvedValue("t") } as unknown as Auth;
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const tree = (id: string) => (
    <QueryClientProvider client={client}>
      <AppContextProvider api={api} auth={auth}>
        <StockHomePage
          householdId={id}
          onOpenProduct={onOpenProduct}
          onAddProduct={onAddProduct}
          onOpenShopping={onOpenShopping}
        />
      </AppContextProvider>
    </QueryClientProvider>
  );
  const view = render(tree(householdId));
  return { get, onOpenProduct, onAddProduct, onOpenShopping, view, tree };
}

function stubWidth(width: number) {
  vi.stubGlobal("matchMedia", (query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query);
    return {
      matches: min !== null && width >= Number(min[1]),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    };
  });
}

describe("StockHomePage", () => {
  it("狭幅ではお知らせボタンを出し、アラートがあれば点を付ける", async () => {
    stubWidth(400);
    setup();
    expect(await screen.findByRole("button", { name: "お知らせ" })).toBeTruthy();
    expect(await screen.findByTestId("notification-dot")).toBeTruthy();
  });

  it("狭幅でもアラートが無ければ点を付けない", async () => {
    stubWidth(400);
    setup("h1", { stocks: [{ ...tissue, forecastDays: 15 }] });
    expect(await screen.findByText("ティッシュ")).toBeTruthy();
    expect(screen.getByRole("button", { name: "お知らせ" })).toBeTruthy();
    expect(screen.queryByTestId("notification-dot")).toBeNull();
  });

  it("広幅ではお知らせボタンを出さない", async () => {
    stubWidth(900);
    setup();
    expect(await screen.findByText("緑茶 500ml")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "お知らせ" })).toBeNull();
  });

  it("商品と状態チップ・予測を出す", async () => {
    setup();
    expect(await screen.findByText("緑茶 500ml")).toBeTruthy();
    expect(screen.getByText("ティッシュ")).toBeTruthy();
    expect(screen.getByText("在庫ぎれ")).toBeTruthy();
    expect(screen.getByText("在庫あり")).toBeTruthy();
    expect(screen.getByText(/あと約15日/)).toBeTruthy();
    expect(screen.getByText("すべて · 2点")).toBeTruthy();
  });

  it("サマリ帯と予測バナーを出す", async () => {
    setup();
    expect(await screen.findByText("在庫ぎれ 1 ・ 在庫わずか 0")).toBeTruthy();
    expect(screen.getByText("ティッシュ はあと約 15 日で切れる予測です")).toBeTruthy();
  });

  it("自分で追加を二重に数えずサマリに含める", async () => {
    const wantedOut = { ...tea, product: { ...tea.product, id: "p4", name: "牛乳" }, wanted: true };
    const wantedOk = { ...tissue, wanted: true, need: "wanted" };
    setup("h1", { stocks: [tea, wantedOut, wantedOk] });
    expect(await screen.findByText("3点 買い物リストにあります")).toBeTruthy();
    expect(screen.getByText("在庫ぎれ 2 ・ 在庫わずか 0 ・ 自分で追加 1")).toBeTruthy();
  });

  it("希望が無ければ自分で追加を出さない", async () => {
    setup();
    expect(await screen.findByText("1点 買い物リストにあります")).toBeTruthy();
    expect(screen.getByText("在庫ぎれ 1 ・ 在庫わずか 0")).toBeTruthy();
  });

  it("合計 0 は足りている表示", async () => {
    setup("h1", { stocks: [tissue] });
    expect(await screen.findByText("在庫はぜんぶ足りています")).toBeTruthy();
    expect(screen.queryByText(/買い物リストにあります/)).toBeNull();
  });

  it("検索中はサマリを出さない", async () => {
    setup();
    await screen.findByText("1点 買い物リストにあります");
    await userEvent.type(screen.getByPlaceholderText("在庫を検索"), "ティッシュ");
    expect(screen.queryByText(/買い物リストにあります/)).toBeNull();
  });

  it("サマリを押すと onOpenShopping", async () => {
    const { onOpenShopping } = setup();
    await userEvent.click(await screen.findByText("1点 買い物リストにあります"));
    expect(onOpenShopping).toHaveBeenCalled();
  });

  it("検索で絞り込む", async () => {
    setup();
    await screen.findByText("緑茶 500ml");
    await userEvent.type(screen.getByPlaceholderText("在庫を検索"), "ティッシュ");
    expect(screen.queryByText("緑茶 500ml")).toBeNull();
    expect(screen.getByText("1件 見つかりました")).toBeTruthy();
  });

  it("検索 0 件の表示", async () => {
    setup();
    await screen.findByText("緑茶 500ml");
    await userEvent.type(screen.getByPlaceholderText("在庫を検索"), "zzz");
    expect(screen.getByText("「zzz」に一致する在庫はありません")).toBeTruthy();
  });

  it("グリッドの選択は再マウントでも保たれる", async () => {
    const { view, tree } = setup();
    await screen.findByText("緑茶 500ml");
    await userEvent.click(screen.getByRole("button", { name: "グリッド" }));
    expect(screen.getByRole("button", { name: "グリッド" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    view.unmount();
    render(tree("h1"));
    await screen.findByText("緑茶 500ml");
    expect(screen.getByRole("button", { name: "グリッド" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("viewer には商品を追加が出ない / owner には出る", async () => {
    setup("h2");
    await screen.findByText("お米");
    expect(screen.queryByRole("button", { name: "商品を追加" })).toBeNull();
    cleanup();
    const { onAddProduct } = setup("h1");
    await screen.findByText("緑茶 500ml");
    await userEvent.click(await screen.findByRole("button", { name: "商品を追加" }));
    expect(onAddProduct).toHaveBeenCalled();
  });

  it("取得エラーでは再試行を出し、空状態は出さない", async () => {
    setup("h1", { fail: true });
    expect(await screen.findByText("在庫を読み込めませんでした")).toBeTruthy();
    expect(screen.getByRole("button", { name: "再試行" })).toBeTruthy();
    expect(screen.queryByText("在庫がまだありません")).toBeNull();
  });

  it("長い商品名は 1 行に切り詰める", async () => {
    const name = "とても長い商品名のトイレットペーパー超吸収ダブル十二ロール入り";
    setup("h1", { stocks: [{ ...tea, product: { ...tea.product, name } }] });
    const el = await screen.findByText(name);
    expect(el.className).toContain("truncate");
  });

  it("カードを押すと onOpenProduct", async () => {
    const { onOpenProduct } = setup();
    await userEvent.click(await screen.findByText("ティッシュ"));
    expect(onOpenProduct).toHaveBeenCalledWith("p2");
  });

  it("世帯を切り替えると別世帯の在庫を取得する", async () => {
    const { view, tree, get } = setup("h1");
    await screen.findByText("緑茶 500ml");
    view.rerender(tree("h2"));
    expect(await screen.findByText("お米")).toBeTruthy();
    expect(screen.queryByText("緑茶 500ml")).toBeNull();
    expect(get).toHaveBeenCalledWith(
      "/api/households/{householdId}/stocks",
      expect.objectContaining({ params: { path: { householdId: "h2" } } }),
    );
  });
});
