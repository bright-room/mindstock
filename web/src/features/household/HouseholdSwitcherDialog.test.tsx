import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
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
              {
                id: "h2",
                name: "実家",
                myRole: "viewer",
                members: [...members, ...members],
              },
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

  it("新規作成した世帯が一覧の再取得中も選択されたままになる", async () => {
    localStorage.setItem("mindstock.active_household.v1", "h2");
    const members = [{ residentId: "r1", displayName: "たろう", role: "owner" }];
    const make = (id: string) => ({
      id,
      name: `${id}の家`,
      myRole: "owner",
      members,
    });
    let created = false;
    let listCalls = 0;
    const get = vi.fn().mockImplementation(async (path: string) => {
      if (path !== "/api/households") {
        return { data: { status: "registered" } };
      }
      listCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 30));
      return {
        data: {
          households: created ? [make("h1"), make("h2"), make("h3")] : [make("h1"), make("h2")],
        },
      };
    });
    const post = vi.fn().mockImplementation(async () => {
      created = true;
      return { data: make("h3") };
    });
    const api = { GET: get, POST: post } as unknown as Api;
    const auth = {
      getToken: vi.fn().mockResolvedValue("t"),
    } as unknown as Auth;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AppContextProvider api={api} auth={auth}>
          <HouseholdSwitcherDialog open onClose={vi.fn()} />
        </AppContextProvider>
      </QueryClientProvider>,
    );
    await screen.findByText("h2の家");
    await userEvent.click(screen.getByText("新しい世帯をつくる(空の在庫から始めます)"));
    await userEvent.type(await screen.findByLabelText("世帯名"), "x");
    await userEvent.click(screen.getByRole("button", { name: "この世帯をつくる" }));
    await waitFor(() => expect(listCalls).toBe(2));
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(localStorage.getItem("mindstock.active_household.v1")).toBe("h3");
  });
});
