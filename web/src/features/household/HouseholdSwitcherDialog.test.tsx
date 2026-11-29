import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Api } from "../../api/client";
import { AppContextProvider } from "../../app/AppProviders";
import type { Auth } from "../../app/auth";
import { HouseholdSwitcherDialog } from "./HouseholdSwitcherDialog";

beforeEach(() => localStorage.clear());
afterEach(cleanup);

function setup() {
  const members = [{ residentId: "r1", displayName: "たろう", role: "owner" }];
  const get = vi.fn().mockImplementation(async (path: string) =>
    path === "/api/households"
      ? {
          data: {
            households: [
              { id: "h1", name: "わたしの家", myRole: "owner", members },
              { id: "h2", name: "実家", myRole: "viewer", members: [...members, ...members] },
            ],
          },
        }
      : { data: { status: "registered" } },
  );
  const api = { GET: get } as unknown as Api;
  const auth = { getToken: vi.fn().mockResolvedValue("t") } as unknown as Auth;
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AppContextProvider api={api} auth={auth}>
        <HouseholdSwitcherDialog open onClose={onClose} />
      </AppContextProvider>
    </QueryClientProvider>,
  );
  return { onClose };
}

describe("HouseholdSwitcherDialog", () => {
  it("各世帯に人数と自分の役割を出し、選ぶと保存して閉じる", async () => {
    const { onClose } = setup();
    expect(await screen.findByText("1人 ・ オーナー")).toBeTruthy();
    expect(screen.getByText("2人 ・ 閲覧のみ")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /実家/ }));
    expect(localStorage.getItem("mindstock.active_household.v1")).toBe("h2");
    expect(onClose).toHaveBeenCalled();
  });

  it("新規作成と招待コード参加の入口を出す", async () => {
    setup();
    expect(await screen.findByText("新しい世帯をつくる(空の在庫から始めます)")).toBeTruthy();
    expect(screen.getByText("招待コードで参加(家族や同居人の世帯に加わる)")).toBeTruthy();
  });
});
