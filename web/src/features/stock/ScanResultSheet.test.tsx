import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ScanResultSheet } from "./ScanResultSheet";
import type { Stock } from "./stockLabels";

afterEach(cleanup);

const stock: Stock = {
  product: {
    id: "p1",
    householdId: "h1",
    name: "トイレットペーパー",
    unit: "ロール",
    minimumStock: 2,
    status: "active",
  },
  quantity: 3,
  status: "ok",
  wanted: false,
  need: "none",
  shortage: 0,
};

function setup(canEdit: boolean, value: Stock | null = stock) {
  const props = { onClose: vi.fn(), onMove: vi.fn(), onOpenProduct: vi.fn() };
  render(<ScanResultSheet stock={value} canEdit={canEdit} {...props} />);
  return props;
}

describe("ScanResultSheet", () => {
  it("商品名と残りを出す", () => {
    setup(true);
    expect(screen.getByRole("dialog", { name: "トイレットペーパー" })).toBeTruthy();
    expect(screen.getByText("残り 3 ロール")).toBeTruthy();
  });

  it("stock が null なら開かない", () => {
    setup(true, null);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("編集できれば使った・補充したで onMove", async () => {
    const { onMove } = setup(true);
    await userEvent.click(screen.getByRole("button", { name: "使った" }));
    expect(onMove).toHaveBeenCalledWith("consume");
    await userEvent.click(screen.getByRole("button", { name: "補充した" }));
    expect(onMove).toHaveBeenCalledWith("replenish");
  });

  it("編集できなければ使った・補充したを出さない", () => {
    setup(false);
    expect(screen.queryByRole("button", { name: "使った" })).toBeNull();
    expect(screen.queryByRole("button", { name: "補充した" })).toBeNull();
  });

  it("詳細を見るで onOpenProduct", async () => {
    const { onOpenProduct } = setup(false);
    await userEvent.click(screen.getByRole("button", { name: "詳細を見る" }));
    expect(onOpenProduct).toHaveBeenCalledWith("p1");
  });
});
