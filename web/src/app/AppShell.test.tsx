import { QueryClient } from "@tanstack/react-query";
import { RouterProvider, createMemoryHistory } from "@tanstack/react-router";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Api } from "../api/client";
import { AppProviders } from "./AppProviders";
import type { Auth } from "./auth";
import { createAppRouter } from "./router";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup(path: string, extraHouseholds: unknown[] = []) {
  const get = vi.fn().mockImplementation(async (p: string) =>
    p === "/api/households"
      ? { data: { households: [{ id: "h1", name: "わたしの家", myRole: "owner", members: [] }, ...extraHouseholds] } }
      : { data: { status: "registered", resident: { id: "r1", displayName: "たろう" } } },
  );
  const auth = { getToken: vi.fn().mockResolvedValue("t") } as unknown as Auth;
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(
    <AppProviders api={{ GET: get } as unknown as Api} auth={auth} queryClient={new QueryClient()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { router };
}

describe("AppShell", () => {
  it("画面幅によらず下部ナビに「在庫」「設定」が並び、世帯切り替えボタンは出ない", async () => {
    setup("/");
    const nav = await screen.findByRole("navigation");
    expect(within(nav).getByRole("button", { name: "在庫" })).toBeTruthy();
    expect(within(nav).getByRole("button", { name: "設定" })).toBeTruthy();
    expect(within(nav).queryByRole("button", { name: /わたしの家/ })).toBeNull();
    expect(within(nav).getAllByRole("button").map((b) => b.textContent)).toEqual([
      "在庫",
      "買い物",
      "履歴",
      "設定",
    ]);
  });

  it("広い画面でもサイドバーではなく下部ナビとヘッダのお知らせを使う", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    setup("/");
    const nav = await screen.findByRole("navigation");
    expect(within(nav).getAllByRole("button").map((b) => b.textContent)).toEqual([
      "在庫",
      "買い物",
      "履歴",
      "設定",
    ]);
    expect(screen.getByRole("button", { name: "お知らせ" })).toBeTruthy();
  });

  it("在庫画面のヘッダの「お知らせ」でシートが開く", async () => {
    setup("/");
    await userEvent.click(await screen.findByRole("button", { name: "お知らせ" }));
    expect(await screen.findByText("在庫減少のお知らせ（将来は Web Push で端末に通知）")).toBeTruthy();
  });

  it("世帯を切り替えるとシートが閉じ、元の世帯へ戻っても開き直さない", async () => {
    localStorage.clear();
    setup("/", [{ id: "h2", name: "実家", myRole: "owner", members: [] }]);
    const subtitle = "在庫減少のお知らせ（将来は Web Push で端末に通知）";
    await userEvent.click(await screen.findByRole("button", { name: "お知らせ" }));
    expect(await screen.findByText(subtitle)).toBeTruthy();

    // 実利用ではモーダルのシートの背面は押せない。世帯切替でシートが閉じる論理を守るテストなので検査を外す
    const behind = userEvent.setup({ pointerEventsCheck: 0 });
    await behind.click(screen.getByText("わたしの家"));
    await userEvent.click(within(await screen.findByRole("dialog")).getByText("実家"));
    await waitFor(() => expect(screen.queryByText(subtitle)).toBeNull());

    await userEvent.click(await screen.findByText("実家"));
    await userEvent.click(within(await screen.findByRole("dialog")).getByText("わたしの家"));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.queryByText(subtitle)).toBeNull();
  });

  it("「買い物」を押すと /shopping へ移り aria-current=page が付く", async () => {
    const { router } = setup("/");
    const nav = await screen.findByRole("navigation");
    await userEvent.click(within(nav).getByRole("button", { name: "買い物" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/shopping"));
    const next = screen.getByRole("navigation");
    expect(within(next).getByRole("button", { name: "買い物" }).getAttribute("aria-current")).toBe(
      "page",
    );
  });

  it("現在地の項目に aria-current=page が付き、「設定」を押すと /settings へ移る", async () => {
    const { router } = setup("/");
    const nav = await screen.findByRole("navigation");
    expect(within(nav).getByRole("button", { name: "在庫" }).getAttribute("aria-current")).toBe(
      "page",
    );
    expect(within(nav).getByRole("button", { name: "設定" }).getAttribute("aria-current")).toBeNull();

    await userEvent.click(within(nav).getByRole("button", { name: "設定" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/settings"));
    const next = screen.getByRole("navigation");
    expect(within(next).getByRole("button", { name: "設定" }).getAttribute("aria-current")).toBe(
      "page",
    );
  });
});
