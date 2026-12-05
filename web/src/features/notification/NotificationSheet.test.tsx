import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Api } from "../../api/client";
import { AppContextProvider } from "../../app/AppProviders";
import type { Auth } from "../../app/auth";
import { NotificationSheet } from "./NotificationSheet";

afterEach(cleanup);

function stock(id: string, name: string, status: string, forecastDays?: number) {
  return {
    product: { id, householdId: "h1", name, unit: "個", minimumStock: 1 },
    quantity: 1,
    status,
    wanted: false,
    need: "none",
    shortage: 0,
    forecastDays,
  };
}

function setup(stocks: unknown[], get = vi.fn().mockResolvedValue({ data: { stocks } })) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onClose = vi.fn();
  const onOpenProduct = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <AppContextProvider
        api={{ GET: get } as unknown as Api}
        auth={{ getToken: vi.fn() } as unknown as Auth}
      >
        <NotificationSheet open householdId="h1" onClose={onClose} onOpenProduct={onOpenProduct} />
      </AppContextProvider>
    </QueryClientProvider>,
  );
  return { onClose, onOpenProduct, client };
}

describe("NotificationSheet", () => {
  it("3 種類の文言を出す", async () => {
    setup([stock("1", "牛乳", "out"), stock("2", "卵", "low"), stock("3", "米", "ok", 3)]);
    expect(await screen.findByText("在庫を切らしています")).toBeTruthy();
    expect(screen.getByText("そろそろ補充どきです")).toBeTruthy();
    expect(screen.getByText("あと約3日で切れそうです")).toBeTruthy();
    expect(screen.getByText("在庫減少のお知らせ（将来は Web Push で端末に通知）")).toBeTruthy();
  });

  it("行を押すと閉じて商品を開く", async () => {
    const { onClose, onOpenProduct } = setup([stock("1", "牛乳", "out")]);
    await userEvent.click(await screen.findByText("牛乳"));
    expect(onClose).toHaveBeenCalled();
    expect(onOpenProduct).toHaveBeenCalledWith("1");
  });

  it("取り直しに失敗したら、直前のお知らせを残さずエラーを出す", async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce({ data: { stocks: [stock("1", "牛乳", "out")] } })
      .mockRejectedValue(new Error("network"));
    const { client } = setup([], get);
    expect(await screen.findByText("在庫を切らしています")).toBeTruthy();
    await act(() => client.invalidateQueries());
    expect(await screen.findByText("お知らせを読み込めませんでした")).toBeTruthy();
    expect(screen.queryByText("在庫を切らしています")).toBeNull();
  });
});
