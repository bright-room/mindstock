import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Api } from "../../api/client";
import { AppContextProvider } from "../../app/AppProviders";
import type { Auth } from "../../app/auth";
import { ACTIVE_HOUSEHOLD_KEY, useActiveHousehold } from "./activeHousehold";

beforeEach(() => localStorage.clear());
afterEach(cleanup);

function Probe() {
  const { active } = useActiveHousehold();
  return <p>{active?.name ?? "なし"}</p>;
}

describe("useActiveHousehold", () => {
  it("保存 ID が一覧に無ければ先頭を選び、保存し直す", async () => {
    localStorage.setItem(ACTIVE_HOUSEHOLD_KEY, "gone");
    const members = [{ residentId: "r1", displayName: "たろう", role: "owner" }];
    const get = vi.fn().mockImplementation(async (path: string) =>
      path === "/api/households"
        ? {
            data: {
              households: [{ id: "h1", name: "わたしの家", myRole: "owner", members }],
            },
          }
        : { data: { status: "registered" } },
    );
    const api = { GET: get } as unknown as Api;
    const auth = {
      getToken: vi.fn().mockResolvedValue("t"),
    } as unknown as Auth;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AppContextProvider api={api} auth={auth}>
          <Probe />
        </AppContextProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("わたしの家")).toBeTruthy();
    await waitFor(() => expect(localStorage.getItem(ACTIVE_HOUSEHOLD_KEY)).toBe("h1"));
  });
});
