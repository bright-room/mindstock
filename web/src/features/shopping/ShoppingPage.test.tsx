import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Api } from "../../api/client";
import { AppContextProvider } from "../../app/AppProviders";
import type { Auth } from "../../app/auth";
import { showNotice } from "../../app/notice";
import type { Stock } from "../stock/stockLabels";
import { ShoppingPage } from "./ShoppingPage";

vi.mock("../../app/notice", () => ({ showNotice: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function stock(id: string, name: string, need: Stock["need"], extra: Partial<Stock> = {}): Stock {
  return {
    product: { id, householdId: "h1", name, unit: "個", minimumStock: 3, status: "active" },
    quantity: 1,
    status: need === "shortage" ? "low" : "ok",
    wanted: need === "wanted",
    need,
    shortage: need === "shortage" ? 2 : 0,
    ...extra,
  };
}

const milk = stock("p1", "牛乳", "shortage", { forecastDays: 2, shortage: 4 });
const egg = stock("p2", "卵", "wanted", { quantity: 6 });

function setup(
  stocks: Stock[],
  opts: { role?: string; putError?: ApiError; fail?: boolean } = {},
) {
  const get = vi.fn().mockImplementation(async (path: string) => {
    if (path === "/api/households") {
      return {
        data: {
          households: [{ id: "h1", name: "家", myRole: opts.role ?? "owner", members: [] }],
        },
      };
    }
    if (path === "/api/households/{householdId}/stocks") {
      if (opts.fail) {
        throw new Error("network");
      }
      return { data: { stocks } };
    }
    return {
      data: { status: "registered", resident: { id: "r1", displayName: "たろう" } },
    };
  });
  const put = vi.fn().mockImplementation(async () => {
    if (opts.putError !== undefined) {
      throw opts.putError;
    }
    return {};
  });
  const post = vi.fn().mockResolvedValue({});
  const onOpenProduct = vi.fn();
  const api = { GET: get, PUT: put, POST: post } as unknown as Api;
  const auth = { getToken: vi.fn().mockResolvedValue("t") } as unknown as Auth;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  render(
    <QueryClientProvider client={client}>
      <AppContextProvider api={api} auth={auth}>
        <ShoppingPage householdId="h1" onOpenProduct={onOpenProduct} />
      </AppContextProvider>
    </QueryClientProvider>,
  );
  return { get, put, onOpenProduct, invalidate };
}

describe("ShoppingPage", () => {
  it("自動と手動の見出し・進捗・行の内容を出す", async () => {
    setup([milk, egg]);
    expect(await screen.findByText("あと 2 点で買い物完了")).toBeTruthy();
    expect(screen.getByText("0/2")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "在庫が少ない" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "自分で追加" })).toBeTruthy();
    expect(screen.getByText("在庫わずか · 目安 4個")).toBeTruthy();
    expect(screen.getByText("あと約2日")).toBeTruthy();
    expect(screen.getByText("在庫 6個")).toBeTruthy();
  });

  it("チェックで進捗が進み、行が薄くなる", async () => {
    const user = userEvent.setup();
    setup([milk, egg]);
    await user.click(await screen.findByRole("checkbox", { name: "牛乳" }));
    expect(screen.getByText("あと 1 点で買い物完了")).toBeTruthy();
    expect(screen.getByText("1/2")).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "牛乳" }).closest("li")?.className).toContain(
      "opacity-50",
    );
  });

  it("手動が 0 なら「在庫が少ない」見出しを出さない", async () => {
    setup([milk]);
    await screen.findByText("あと 1 点で買い物完了");
    expect(screen.queryByRole("heading", { name: "在庫が少ない" })).toBeNull();
  });

  it("行が 0 なら空状態を出す", async () => {
    setup([stock("p3", "塩", "none")]);
    expect(await screen.findByText("買うものはありません")).toBeTruthy();
  });

  it("取得に失敗したら空状態でなくエラーと再試行を出す", async () => {
    setup([], { fail: true });
    expect(await screen.findByText("在庫を読み込めませんでした")).toBeTruthy();
    expect(screen.getByRole("button", { name: "再試行" })).toBeTruthy();
    expect(screen.queryByText("買うものはありません")).toBeNull();
  });

  it("商品名で onOpenProduct を呼ぶ", async () => {
    const user = userEvent.setup();
    const { onOpenProduct } = setup([milk]);
    await user.click(await screen.findByRole("button", { name: "牛乳" }));
    expect(onOpenProduct).toHaveBeenCalledWith("p1");
  });

  it("リストから外すで wanted=false を送り通知する", async () => {
    const user = userEvent.setup();
    const { put } = setup([milk, egg]);
    await user.click(await screen.findByRole("button", { name: "リストから外す" }));
    await waitFor(() => expect(showNotice).toHaveBeenCalledWith("買い物リストから外しました"));
    const [path, init] = put.mock.calls[0];
    expect(path).toBe("/api/products/{productId}/wanted");
    expect(init.params).toEqual({ path: { productId: "p2" } });
    expect(init.body).toEqual({ wanted: false });
  });

  it("外すが 409 ならアーカイブ済みを通知して在庫を取り直す", async () => {
    const user = userEvent.setup();
    const { invalidate } = setup([egg], { putError: new ApiError(409, "conflict", "x") });
    await user.click(await screen.findByRole("button", { name: "リストから外す" }));
    await waitFor(() =>
      expect(showNotice).toHaveBeenCalledWith("この商品はアーカイブされています"),
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["stocks", "h1"] });
  });

  it("補充は日付欄なしのシートを開く", async () => {
    const user = userEvent.setup();
    setup([milk]);
    await user.click(await screen.findByRole("button", { name: "補充" }));
    expect(await screen.findByText("補充する")).toBeTruthy();
    expect(screen.queryByLabelText("日付")).toBeNull();
  });

  it("在庫から探して追加でシートを開く", async () => {
    const user = userEvent.setup();
    setup([milk, stock("p3", "塩", "none")]);
    await user.click(await screen.findByRole("button", { name: /在庫から探して追加/ }));
    expect(await screen.findByText("在庫から追加")).toBeTruthy();
    expect(screen.getByText("塩")).toBeTruthy();
  });

  it("viewer には追加・外す・補充を出さず、チェックは出す", async () => {
    const { get } = setup([milk, egg], { role: "viewer" });
    await screen.findByText("あと 2 点で買い物完了");
    // 世帯(権限)の取得が済むのを待ってから、出ていないことを確かめる
    await waitFor(() => expect(get).toHaveBeenCalledWith("/api/households"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole("button", { name: /在庫から探して追加/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "リストから外す" })).toBeNull();
    expect(screen.queryByRole("button", { name: "補充" })).toBeNull();
    expect(screen.getByRole("checkbox", { name: "牛乳" })).toBeTruthy();
  });
});
