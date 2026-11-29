import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Api } from "../../api/client";
import { AppContextProvider } from "../../app/AppProviders";
import type { Auth } from "../../app/auth";
import { showNotice } from "../../app/notice";
import type { Stock } from "../stock/stockLabels";
import { AddToListSheet } from "./AddToListSheet";

vi.mock("../../app/notice", () => ({ showNotice: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function stock(id: string, name: string, need: Stock["need"]): Stock {
  return {
    product: { id, householdId: "h1", name, unit: "個", minimumStock: 2, status: "active" },
    quantity: 4,
    status: "ok",
    wanted: need === "wanted",
    need,
    shortage: 0,
  };
}

function setup(stocks: Stock[], putError?: ApiError) {
  const put = vi.fn().mockImplementation(async () => {
    if (putError !== undefined) {
      throw putError;
    }
    return {};
  });
  const onClose = vi.fn();
  const api = { PUT: put } as unknown as Api;
  const auth = { getToken: vi.fn() } as unknown as Auth;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const tree = (list: Stock[], open: boolean) => (
    <QueryClientProvider client={client}>
      <AppContextProvider api={api} auth={auth}>
        <AddToListSheet open={open} householdId="h1" stocks={list} onClose={onClose} />
      </AppContextProvider>
    </QueryClientProvider>
  );
  const view = render(tree(stocks, true));
  return { put, onClose, invalidate, view, tree };
}

describe("AddToListSheet", () => {
  it("候補は need が none の商品だけ", () => {
    setup([stock("a", "緑茶", "none"), stock("b", "牛乳", "shortage"), stock("c", "卵", "wanted")]);
    expect(screen.getByText("緑茶")).toBeTruthy();
    expect(screen.queryByText("牛乳")).toBeNull();
    expect(screen.queryByText("卵")).toBeNull();
    expect(screen.getByText("在庫 4個")).toBeTruthy();
  });

  it("追加で wanted=true を送り、行は追加済みになってシートは開いたまま", async () => {
    const user = userEvent.setup();
    const { put, onClose } = setup([stock("a", "緑茶", "none")]);
    await user.click(screen.getByRole("button", { name: "追加" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "追加済み" })).toBeTruthy());
    const [path, init] = put.mock.calls[0];
    expect(path).toBe("/api/products/{productId}/wanted");
    expect(init.params).toEqual({ path: { productId: "a" } });
    expect(init.body).toEqual({ wanted: true });
    expect((screen.getByRole("button", { name: "追加済み" }) as HTMLButtonElement).disabled).toBe(true);
    expect(showNotice).toHaveBeenCalledWith("買い物リストに追加しました");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("候補が 0 なら全件が載っている旨を出す", () => {
    setup([stock("b", "牛乳", "shortage")]);
    expect(screen.getByText("すべての在庫がすでに買い物リストにあります。")).toBeTruthy();
  });

  it("検索に一致しなければ該当なしを出す", async () => {
    const user = userEvent.setup();
    setup([stock("a", "緑茶", "none")]);
    await user.type(screen.getByPlaceholderText("在庫の商品名で検索"), "zzz");
    expect(screen.getByText("該当する在庫がありません。")).toBeTruthy();
  });

  it("閉じるで onClose", async () => {
    const user = userEvent.setup();
    const { onClose } = setup([stock("a", "緑茶", "none")]);
    await user.click(screen.getByRole("button", { name: "閉じる" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("409 ならアーカイブ済みを通知して在庫を取り直す", async () => {
    const user = userEvent.setup();
    const { invalidate } = setup([stock("a", "緑茶", "none")], new ApiError(409, "conflict", "x"));
    await user.click(screen.getByRole("button", { name: "追加" }));
    await waitFor(() =>
      expect(showNotice).toHaveBeenCalledWith("この商品はアーカイブされています"),
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["stocks", "h1"] });
    expect(screen.getByRole("button", { name: "追加" })).toBeTruthy();
  });

  it("閉じて開き直すと追加済みの表示と検索語を持ち越さない", async () => {
    const user = userEvent.setup();
    const a = stock("a", "緑茶", "none");
    const { view, tree } = setup([a]);
    await user.type(screen.getByPlaceholderText("在庫の商品名で検索"), "緑");
    await user.click(screen.getByRole("button", { name: "追加" }));
    await screen.findByRole("button", { name: "追加済み" });
    await user.click(screen.getByRole("button", { name: "閉じる" }));
    // 外された結果、在庫が none に戻って再び候補になる
    view.rerender(tree([stock("a", "緑茶", "none")], false));
    view.rerender(tree([stock("a", "緑茶", "none")], true));
    const button = await screen.findByRole("button", { name: "追加" });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByPlaceholderText("在庫の商品名で検索") as HTMLInputElement).value).toBe("");
  });
});
