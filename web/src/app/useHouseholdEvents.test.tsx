import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Api } from "../api/client";
import { AppContextProvider } from "./AppProviders";
import type { Auth } from "./auth";
import type { ConnectHouseholdEvents, HouseholdEventHandlers } from "./householdEvents";
import { clearNotice, useNotice } from "./notice";
import { useHouseholdEvents } from "./useHouseholdEvents";

function setup() {
  const connections: {
    householdId: string;
    handlers: HouseholdEventHandlers;
    close: () => void;
  }[] = [];
  const events: ConnectHouseholdEvents = (householdId, handlers) => {
    const close = vi.fn();
    connections.push({ householdId, handlers, close });
    return close;
  };
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <AppContextProvider api={{} as Api} auth={{} as Auth} events={events}>
        {children}
      </AppContextProvider>
    </QueryClientProvider>
  );
  return { connections, queryClient, invalidate, wrapper };
}

const keys = (spy: ReturnType<typeof setup>["invalidate"]) =>
  spy.mock.calls.map(([filter]) => filter?.queryKey);

afterEach(() => clearNotice());

describe("useHouseholdEvents", () => {
  it("stock.changed invalidates stocks, movements and activity", () => {
    const { connections, invalidate, wrapper } = setup();
    renderHook(() => useHouseholdEvents("h1"), { wrapper });
    connections[0].handlers.onEvent({ type: "stock.changed", productId: "p1" });
    expect(keys(invalidate)).toEqual([
      ["stocks", "h1"],
      ["movements", "h1", "p1"],
      ["activity", "h1"],
    ]);
  });

  it("product.changed invalidates stocks, products, movements and activity", () => {
    const { connections, invalidate, wrapper } = setup();
    renderHook(() => useHouseholdEvents("h1"), { wrapper });
    connections[0].handlers.onEvent({ type: "product.changed", productId: "p1" });
    expect(keys(invalidate)).toEqual([
      ["stocks", "h1"],
      ["products", "h1"],
      ["movements", "h1", "p1"],
      ["activity", "h1"],
    ]);
  });

  it("household.changed invalidates households, session, invitations, activity and movements", () => {
    const { connections, invalidate, wrapper } = setup();
    renderHook(() => useHouseholdEvents("h1"), { wrapper });
    connections[0].handlers.onEvent({ type: "household.changed" });
    expect(keys(invalidate)).toEqual([
      ["households"],
      ["session"],
      ["invitations", "h1"],
      ["activity", "h1"],
      ["movements", "h1"],
    ]);
  });

  it("membership.revoked invalidates households and shows a notice", () => {
    const { connections, invalidate, wrapper } = setup();
    const { result } = renderHook(() => useNotice());
    renderHook(() => useHouseholdEvents("h1"), { wrapper });
    act(() => connections[0].handlers.onEvent({ type: "membership.revoked" }));
    expect(keys(invalidate)).toEqual([["households"]]);
    expect(result.current).toBe("この世帯のメンバーではなくなりました");
  });

  it("onGone invalidates households and shows the same notice as membership.revoked", () => {
    const { connections, invalidate, wrapper } = setup();
    const { result } = renderHook(() => useNotice());
    renderHook(() => useHouseholdEvents("h1"), { wrapper });
    act(() => connections[0].handlers.onGone());
    expect(keys(invalidate)).toEqual([["households"]]);
    expect(result.current).toBe("この世帯のメンバーではなくなりました");
  });

  it("onReconnect invalidates every query of the household", () => {
    const { connections, queryClient, wrapper } = setup();
    queryClient.setQueryData(["stocks", "h1"], 1);
    queryClient.setQueryData(["products", "h1", "archived"], 1);
    queryClient.setQueryData(["households"], 1);
    queryClient.setQueryData(["stocks", "h2"], 1);
    renderHook(() => useHouseholdEvents("h1"), { wrapper });
    connections[0].handlers.onReconnect();
    const invalid = (k: unknown[]) => queryClient.getQueryState(k)?.isInvalidated;
    expect(invalid(["stocks", "h1"])).toBe(true);
    expect(invalid(["products", "h1", "archived"])).toBe(true);
    expect(invalid(["households"])).toBe(true);
    expect(invalid(["stocks", "h2"])).toBe(false);
  });

  it("reconnects when the active household changes", () => {
    const { connections, wrapper } = setup();
    const { rerender, unmount } = renderHook(({ id }) => useHouseholdEvents(id), {
      wrapper,
      initialProps: { id: "h1" },
    });
    rerender({ id: "h2" });
    expect(connections.map((c) => c.householdId)).toEqual(["h1", "h2"]);
    expect(connections[0].close).toHaveBeenCalledTimes(1);
    expect(connections[1].close).not.toHaveBeenCalled();
    unmount();
    expect(connections[1].close).toHaveBeenCalledTimes(1);
  });
});
