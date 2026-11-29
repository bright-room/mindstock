import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Button } from "./Button";
import { IconButton } from "./IconButton";
import { Spinner } from "./Spinner";
import { StatusChip } from "./StatusChip";
import { Thumbnail } from "./Thumbnail";

afterEach(cleanup);

describe("基本部品", () => {
  it("Button の loading は disabled + aria-busy で、名前は変わらない", () => {
    render(<Button loading>保存</Button>);
    const button = screen.getByRole("button", { name: "保存" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("sm の Button は押せる領域を広げるクラスを持つ", () => {
    render(<Button size="sm">補充</Button>);
    const cls = screen.getByRole("button", { name: "補充" }).className;
    expect(cls).toContain("after:-inset-y-1");
  });

  it("Button の onBand は白いフォーカスリング、既定は primary-ink", () => {
    render(
      <>
        <Button onBand>帯の上</Button>
        <Button>通常</Button>
      </>,
    );
    expect(screen.getByRole("button", { name: "帯の上" }).className).toContain(
      "focus-visible:outline-white",
    );
    expect(screen.getByRole("button", { name: "通常" }).className).toContain(
      "focus-visible:outline-primary-ink",
    );
  });

  it("IconButton の inverse も白いフォーカスリング", () => {
    render(
      <IconButton label="追加" tone="inverse">
        x
      </IconButton>,
    );
    expect(screen.getByRole("button", { name: "追加" }).className).toContain(
      "focus-visible:outline-white",
    );
  });

  it("Button の既定 type は button", () => {
    render(<Button>保存</Button>);
    expect(screen.getByRole("button").getAttribute("type")).toBe("button");
  });

  it("IconButton は label で見つかる", () => {
    render(<IconButton label="お知らせ">x</IconButton>);
    expect(screen.getByRole("button", { name: "お知らせ" })).toBeTruthy();
  });

  it("Spinner は既定ラベルを持つ", () => {
    render(<Spinner />);
    expect(screen.getByRole("progressbar", { name: "読み込み中" })).toBeTruthy();
  });

  it("StatusChip は状態の文言を表示する", () => {
    render(<StatusChip status="low" />);
    expect(screen.getByText("在庫わずか")).toBeTruthy();
  });

  it("Thumbnail は画像があれば img、無ければ頭文字", () => {
    const { unmount } = render(<Thumbnail name="牛乳" imageUrl="/m.png" />);
    expect(screen.getByRole("img", { name: "牛乳の画像" })).toBeTruthy();
    unmount();
    render(<Thumbnail name="牛乳" />);
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("牛")).toBeTruthy();
  });
});
