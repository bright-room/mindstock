import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dialog } from "./Dialog";
import { Sheet } from "./Sheet";
import { Toast } from "./Toast";

afterEach(cleanup);

function Opener({ onClose }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        開く
      </button>
      <Dialog
        open={open}
        onClose={() => {
          onClose?.();
          setOpen(false);
        }}
        title="世帯を作成"
      >
        <button type="button">一つ目</button>
        <button type="button">二つ目</button>
      </Dialog>
    </>
  );
}

describe("重ね表示", () => {
  it("Dialog は title を accessible name に持つ", () => {
    render(
      <Dialog open onClose={() => {}} title="世帯を作成">
        中身
      </Dialog>,
    );
    expect(screen.getByRole("dialog", { name: "世帯を作成" })).toBeTruthy();
  });

  it("開いた直後のフォーカスは dialog 自体にある", async () => {
    const user = userEvent.setup();
    render(<Opener />);
    await user.click(screen.getByRole("button", { name: "開く" }));
    const dialog = await screen.findByRole("dialog");
    expect(document.activeElement).toBe(dialog);
  });

  it("data-autofocus の入力欄があれば、開いた直後はそこにフォーカスがある", async () => {
    render(
      <Dialog open onClose={() => {}} title="世帯名の変更">
        <input aria-label="名前" data-autofocus />
      </Dialog>,
    );
    const input = await screen.findByLabelText("名前");
    await waitFor(() => expect(document.activeElement).toBe(input));
  });

  it("Escape で onClose が呼ばれ、フォーカスが開いたボタンに戻る", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Opener onClose={onClose} />);
    const opener = screen.getByRole("button", { name: "開く" });
    await user.click(opener);
    await screen.findByRole("dialog");
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it("Tab を押してもフォーカスは dialog の内側に留まる", async () => {
    const user = userEvent.setup();
    render(<Opener />);
    await user.click(screen.getByRole("button", { name: "開く" }));
    const dialog = await screen.findByRole("dialog");
    for (let i = 0; i < 3; i += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
  });

  it("Sheet は title を accessible name に持つ", () => {
    render(
      <Sheet open onClose={() => {}} title="お知らせ">
        中身
      </Sheet>,
    );
    expect(screen.getByRole("dialog", { name: "お知らせ" })).toBeTruthy();
  });

  it("Toast は message を表示する", () => {
    render(<Toast message="保存しました" onClose={() => {}} />);
    expect(screen.getByText("保存しました")).toBeTruthy();
  });
});
