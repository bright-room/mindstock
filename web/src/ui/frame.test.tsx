import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BottomNav } from "./BottomNav";
import { ErrorState } from "./ErrorState";
import { PageHeader } from "./PageHeader";

afterEach(cleanup);

describe("PageHeader", () => {
  it("見出しを h1 で描く", () => {
    render(<PageHeader title="在庫" />);
    expect(screen.getByRole("heading", { level: 1, name: "在庫" })).toBeTruthy();
  });

  it("onBack があれば「戻る」ボタンが出て、押すと呼ばれる", async () => {
    const onBack = vi.fn();
    render(<PageHeader title="商品" onBack={onBack} />);
    await userEvent.click(screen.getByRole("button", { name: "戻る" }));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it("actions の中は白いフォーカスリングに強制される", () => {
    render(<PageHeader title="在庫" actions={<button type="button">追加</button>} />);
    const wrapper = screen.getByRole("button", { name: "追加" }).parentElement;
    expect(wrapper?.className).toContain("[&_:focus-visible]:outline-white");
  });

  it("onBack が無ければ「戻る」は出ない", () => {
    render(<PageHeader title="在庫" />);
    expect(screen.queryByRole("button", { name: "戻る" })).toBeNull();
  });
});

describe("BottomNav", () => {
  const items = [
    { to: "/", label: "在庫" },
    { to: "/shopping", label: "買い物" },
  ];

  it("現在地の項目だけ aria-current=page", () => {
    render(<BottomNav items={items} current="/" onSelect={() => {}} />);
    expect(screen.getByRole("button", { name: "在庫" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("button", { name: "買い物" }).getAttribute("aria-current")).toBeNull();
  });

  it("項目を押すと onSelect(to)", async () => {
    const onSelect = vi.fn();
    render(<BottomNav items={items} current="/" onSelect={onSelect} />);
    await userEvent.click(screen.getByRole("button", { name: "買い物" }));
    expect(onSelect).toHaveBeenCalledWith("/shopping");
  });
});

describe("ErrorState", () => {
  it("「再試行」で onRetry が呼ばれる", async () => {
    const onRetry = vi.fn();
    render(<ErrorState message="読み込めませんでした" onRetry={onRetry} />);
    expect(screen.getByText("読み込めませんでした")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "再試行" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
