import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Api } from "../../api/client";
import { AppContextProvider } from "../../app/AppProviders";
import type { Auth } from "../../app/auth";
import { ActivityPage } from "./ActivityPage";
import type { ActivityEntry } from "./useActivity";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const now = new Date(2026, 10, 29, 12, 0);

function entry(id: number, extra: Partial<ActivityEntry> = {}): ActivityEntry {
  return {
    id,
    kind: "replenishment",
    quantity: 3,
    effectiveQuantity: 3,
    occurredAt: new Date(2026, 10, 29, 9, 5).toISOString(),
    actor: { residentId: "r1", displayName: "太郎" },
    note: "",
    product: { id: "p1", name: "牛乳", unit: "個" },
    ...extra,
  } as unknown as ActivityEntry;
}

function setup(entries: ActivityEntry[], fail = false) {
  const get = vi.fn().mockImplementation(async () => {
    if (fail) {
      throw new Error("network");
    }
    return { data: { entries } };
  });
  const onOpenProduct = vi.fn();
  const api = { GET: get } as unknown as Api;
  const auth = { getToken: vi.fn().mockResolvedValue("t") } as unknown as Auth;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AppContextProvider api={api} auth={auth}>
        <ActivityPage householdId="h1" onOpenProduct={onOpenProduct} now={now} />
      </AppContextProvider>
    </QueryClientProvider>,
  );
  return { onOpenProduct };
}

describe("ActivityPage", () => {
  it("日の見出しと行と時刻を出す", async () => {
    setup([entry(1)]);
    expect(await screen.findByText("今日")).toBeTruthy();
    expect(screen.getByText("補充 3個 · 太郎")).toBeTruthy();
    expect(screen.getByText("9:05")).toBeTruthy();
  });

  it("訂正済みは実効数量と訂正済を出す", async () => {
    setup([
      entry(1, {
        kind: "consumption",
        quantity: 3,
        effectiveQuantity: 2,
        correction: { quantity: 2, reason: "数え間違い" },
      } as Partial<ActivityEntry>),
    ]);
    expect(await screen.findByText("消費 2個 · 太郎 · 訂正済")).toBeTruthy();
  });

  it("0 件は空状態", async () => {
    setup([]);
    expect(await screen.findByText("まだ記録がありません")).toBeTruthy();
  });

  it("取得エラーでは空状態を出さない", async () => {
    setup([], true);
    expect(await screen.findByText("履歴を読み込めませんでした")).toBeTruthy();
    expect(screen.queryByText("まだ記録がありません")).toBeNull();
  });

  it("行を押すと商品を開く", async () => {
    const { onOpenProduct } = setup([entry(1)]);
    await userEvent.click(await screen.findByText("牛乳"));
    expect(onOpenProduct).toHaveBeenCalledWith("p1");
  });
});
