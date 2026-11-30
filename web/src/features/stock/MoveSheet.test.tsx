import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Api } from "../../api/client";
import { AppContextProvider } from "../../app/AppProviders";
import type { Auth } from "../../app/auth";
import { showNotice } from "../../app/notice";
import { MoveSheet } from "./MoveSheet";
import { localDateOf, toInputValue } from "./occurredAt";
import type { Stock } from "./stockLabels";

vi.mock("../../app/notice", () => ({ showNotice: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function tea(quantity: number): Stock {
  return {
    product: {
      id: "p1",
      householdId: "h1",
      name: "緑茶",
      unit: "個",
      minimumStock: 2,
      status: "active",
    },
    quantity,
    status: "ok",
    wanted: false,
    need: "none",
    shortage: 0,
  };
}

function setup(opts: {
  mode: "replenish" | "consume";
  quantity?: number;
  error?: ApiError;
  hideDate?: boolean;
}) {
  const post = vi.fn().mockImplementation(async () => {
    if (opts.error !== undefined) {
      throw opts.error;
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
        <MoveSheet
          open
          mode={opts.mode}
          stock={tea(opts.quantity ?? 5)}
          householdId="h1"
          hideDate={opts.hideDate}
          onClose={onClose}
        />
      </AppContextProvider>
    </QueryClientProvider>,
  );
  return { post, onClose, invalidate };
}

describe("MoveSheet", () => {
  it("+ を 2 回押して補充を送信する", async () => {
    const user = userEvent.setup();
    const { post, onClose, invalidate } = setup({ mode: "replenish" });
    expect(screen.getByText("緑茶（現在 5個）")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "増やす" }));
    await user.click(screen.getByRole("button", { name: "増やす" }));
    await user.click(screen.getByRole("button", { name: "3個 補充" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(post).toHaveBeenCalledTimes(1);
    const [path, init] = post.mock.calls[0];
    expect(path).toBe("/api/products/{productId}/replenishments");
    expect(init.params).toEqual({ path: { productId: "p1" } });
    expect(init.body.quantity).toBe(3);
    expect(init.body.note).toBe("");
    expect(new Date(init.body.occurredAt).getDate()).toBe(new Date().getDate());
    expect(showNotice).toHaveBeenCalledWith("補充しました");
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["stocks", "h1"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["movements", "h1", "p1"] });
  });

  it("「昨日」を選ぶと発生日が 1 日前になる", async () => {
    const user = userEvent.setup();
    const { post } = setup({ mode: "consume" });
    await user.click(screen.getByRole("button", { name: "昨日" }));
    await user.type(screen.getByPlaceholderText("メモ（任意）"), "朝食");
    await user.click(screen.getByRole("button", { name: "1個 消費" }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    const [path, init] = post.mock.calls[0];
    expect(path).toBe("/api/products/{productId}/consumptions");
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    expect(new Date(init.body.occurredAt).getDate()).toBe(yesterday.getDate());
    expect(init.body.note).toBe("朝食");
  });

  it("日付入力の max は今日で、チップは今日・昨日・おととい", () => {
    setup({ mode: "consume" });
    for (const label of ["今日", "昨日", "おととい"]) {
      expect(screen.getByRole("button", { name: label })).toBeTruthy();
    }
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    expect(screen.getByLabelText("日付").getAttribute("max")).toBe(today);
  });

  it("在庫が足りない消費はマイナス在庫を警告し、確定できない", async () => {
    const user = userEvent.setup();
    const { post } = setup({ mode: "consume", quantity: 1 });
    expect(screen.queryByText(/マイナス在庫/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "増やす" }));
    expect(screen.getByText(/マイナス在庫/)).toBeTruthy();
    const submit = screen.getByRole("button", { name: "2個 消費" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: "減らす" }));
    expect((screen.getByRole("button", { name: "1個 消費" }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect(post).not.toHaveBeenCalled();
  });

  it("補充で在庫の上限を超えるなら警告し、確定できない", async () => {
    const user = userEvent.setup();
    const { post } = setup({ mode: "replenish", quantity: 999_998 });
    expect(screen.queryByText(/上限/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "増やす" }));
    expect(screen.getByText(/上限/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "2個 補充" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(post).not.toHaveBeenCalled();
  });

  it("未来日を手入力しても今日に丸める", async () => {
    const user = userEvent.setup();
    const { post } = setup({ mode: "consume" });
    const input = screen.getByLabelText("日付") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "2999-01-01" } });
    expect(input.value).toBe(toInputValue(localDateOf(new Date())));
    await user.click(screen.getByRole("button", { name: "1個 消費" }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(new Date(post.mock.calls[0][1].body.occurredAt).getFullYear()).toBe(
      new Date().getFullYear(),
    );
  });

  it("最小は 1 で、それ以上は減らせない", () => {
    setup({ mode: "replenish" });
    expect((screen.getByRole("button", { name: "減らす" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("消費の 409 は在庫不足を通知して閉じ、在庫を取り直す", async () => {
    const user = userEvent.setup();
    const { onClose, invalidate } = setup({
      mode: "consume",
      error: new ApiError(409, "conflict", "x"),
    });
    await user.click(screen.getByRole("button", { name: "1個 消費" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(showNotice).toHaveBeenCalledWith("在庫が足りません");
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["stocks", "h1"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["movements", "h1", "p1"] });
  });

  it("補充の 409 はアーカイブ済みを通知して閉じる", async () => {
    const user = userEvent.setup();
    const { onClose } = setup({ mode: "replenish", error: new ApiError(409, "conflict", "x") });
    await user.click(screen.getByRole("button", { name: "1個 補充" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(showNotice).toHaveBeenCalledWith("この商品はアーカイブされています");
  });

  it("hideDate では日付欄とチップを出さず、送信時刻を occurredAt にする", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.setSystemTime(new Date("2026-03-05T10:20:30.000Z"));
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const { post, onClose } = setup({ mode: "replenish", hideDate: true });
      expect(screen.queryByLabelText("日付")).toBeNull();
      expect(screen.queryByText("いつの出来事？")).toBeNull();
      expect(screen.queryByText("昨日")).toBeNull();
      await user.click(screen.getByRole("button", { name: "1個 補充" }));
      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(post.mock.calls[0][1].body.occurredAt).toBe("2026-03-05T10:20:30.000Z");
    } finally {
      vi.useRealTimers();
    }
  });

  it("その他のエラーは閉じずに通知する", async () => {
    const user = userEvent.setup();
    const { onClose } = setup({ mode: "consume", error: new ApiError(500, "internal", "x") });
    await user.click(screen.getByRole("button", { name: "1個 消費" }));
    await waitFor(() => expect(showNotice).toHaveBeenCalledWith("保存できませんでした"));
    expect(onClose).not.toHaveBeenCalled();
  });
});
