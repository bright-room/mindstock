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

// 画面幅(px)に応じて min-width クエリが一致する matchMedia を差し込む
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
  it("840px 未満では下部ナビに「在庫」「設定」が並び、世帯切り替えボタンは出ない", async () => {
    stubWidth(839);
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

  it("840px 以上では左サイドバーに世帯名と項目が出て、世帯名で切り替えダイアログが開く", async () => {
    stubWidth(840);
    setup("/");
    const nav = await screen.findByRole("navigation");
    expect(within(nav).getByRole("button", { name: "在庫" })).toBeTruthy();
    expect(within(nav).getByRole("button", { name: "設定" })).toBeTruthy();
    expect(
      within(nav)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["わたしの家", "在庫", "買い物", "履歴", "設定", "お知らせ"]);
    await userEvent.click(within(nav).getByRole("button", { name: /わたしの家/ }));
    expect(await screen.findByText("世帯を切り替え")).toBeTruthy();
  });

  it("広幅のサイドバーの「お知らせ」でシートが開く", async () => {
    stubWidth(840);
    setup("/");
    const nav = await screen.findByRole("navigation");
    await userEvent.click(within(nav).getByRole("button", { name: "お知らせ" }));
    expect(await screen.findByText("在庫減少のお知らせ（将来は Web Push で端末に通知）")).toBeTruthy();
  });

  it("世帯を切り替えるとシートが閉じ、元の世帯へ戻っても開き直さない", async () => {
    stubWidth(840);
    localStorage.clear();
    setup("/", [{ id: "h2", name: "実家", myRole: "owner", members: [] }]);
    const subtitle = "在庫減少のお知らせ（将来は Web Push で端末に通知）";
    const nav = await screen.findByRole("navigation");
    await userEvent.click(within(nav).getByRole("button", { name: "お知らせ" }));
    expect(await screen.findByText(subtitle)).toBeTruthy();

    // Radix のシートは背面を pointer-events: none にするため、状態の持ち越しを見る目的で検査を外す
    const behind = userEvent.setup({ pointerEventsCheck: 0 });
    await behind.click(within(nav).getByText("わたしの家"));
    await userEvent.click(within(await screen.findByRole("dialog")).getByText("実家"));
    await waitFor(() => expect(screen.queryByText(subtitle)).toBeNull());

    await userEvent.click(within(nav).getByText("実家"));
    await userEvent.click(within(await screen.findByRole("dialog")).getByText("わたしの家"));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.queryByText(subtitle)).toBeNull();
  });

  it("「買い物」を押すと /shopping へ移り aria-current=page が付く", async () => {
    stubWidth(839);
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
    stubWidth(839);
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
