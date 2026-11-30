import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Api } from "../../api/client";
import { AppContextProvider } from "../../app/AppProviders";
import type { Auth } from "../../app/auth";
import { showNotice } from "../../app/notice";
import { CorrectDialog } from "./CorrectDialog";
import type { Movement } from "./useStocks";

vi.mock("../../app/notice", () => ({ showNotice: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const movement: Movement = {
  id: 7,
  kind: "consumption",
  quantity: 3,
  effectiveQuantity: 3,
  occurredAt: "2026-11-28T03:00:00Z",
  actor: { residentId: "r1", displayName: "たろう" },
  note: "",
};

function setup(error?: ApiError) {
  const post = vi.fn().mockImplementation(async () => {
    if (error !== undefined) {
      throw error;
    }
    return {};
  });
  const onClose = vi.fn();
  const api = { POST: post } as unknown as Api;
  const auth = { getToken: vi.fn() } as unknown as Auth;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  render(
    <QueryClientProvider client={client}>
      <AppContextProvider api={api} auth={auth}>
        <CorrectDialog
          open
          movement={movement}
          householdId="h1"
          productId="p1"
          onClose={onClose}
        />
      </AppContextProvider>
    </QueryClientProvider>,
  );
  return { post, onClose, invalidate };
}

describe("CorrectDialog", () => {
  it("理由が空白のみなら確定できない", async () => {
    const user = userEvent.setup();
    setup();
    const submit = screen.getByRole("button", { name: "訂正を記録する" });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    await user.type(screen.getByPlaceholderText("訂正の理由（入力推奨）"), "   ");
    expect((submit as HTMLButtonElement).disabled).toBe(true);
  });

  it("実効数量から始めて訂正を送信し、閉じる", async () => {
    const user = userEvent.setup();
    const { post, onClose, invalidate } = setup();
    await user.click(screen.getByRole("button", { name: "減らす" }));
    await user.type(screen.getByPlaceholderText("訂正の理由（入力推奨）"), " 数え間違い ");
    await user.click(screen.getByRole("button", { name: "訂正を記録する" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const [path, init] = post.mock.calls[0];
    expect(path).toBe("/api/movements/{movementId}/corrections");
    expect(init.params).toEqual({ path: { movementId: 7 } });
    expect(init.body).toEqual({ quantity: 2, reason: "数え間違い" });
    expect(showNotice).toHaveBeenCalledWith("訂正を記録しました");
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["stocks", "h1"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["movements", "h1", "p1"] });
  });

  it("409 は通知して閉じず、取り直す", async () => {
    const user = userEvent.setup();
    const { onClose, invalidate } = setup(new ApiError(409, "conflict", "x"));
    await user.type(screen.getByPlaceholderText("訂正の理由（入力推奨）"), "理由");
    await user.click(screen.getByRole("button", { name: "訂正を記録する" }));
    await waitFor(() =>
      expect(showNotice).toHaveBeenCalledWith("訂正すると在庫がマイナスか上限超えになります"),
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["stocks", "h1"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["movements", "h1", "p1"] });
  });

  it("404 は通知して閉じ、取り直す", async () => {
    const user = userEvent.setup();
    const { onClose, invalidate } = setup(new ApiError(404, "not_found", "x"));
    await user.type(screen.getByPlaceholderText("訂正の理由（入力推奨）"), "理由");
    await user.click(screen.getByRole("button", { name: "訂正を記録する" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(showNotice).toHaveBeenCalledWith("この記録は見つかりませんでした");
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["stocks", "h1"] });
  });
});
