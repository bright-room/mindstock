import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScanDialog } from "./ScanDialog";
import { createJanDetector } from "./detector";

const detect = vi.fn();
vi.mock("./detector", () => ({
  createJanDetector: vi.fn(async () => ({ detect })),
}));

const stop = vi.fn();
const getUserMedia = vi.fn();

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  // jsdom には play() が無い
  HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
  getUserMedia.mockResolvedValue({ getTracks: () => [{ stop }] });
  vi.stubGlobal("navigator", { ...navigator, mediaDevices: { getUserMedia } });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  detect.mockReset();
  getUserMedia.mockReset();
});

// カメラ起動と検出ループを進める
async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe("ScanDialog", () => {
  it("読み取った有効な JAN で onDetected を 1 回だけ呼び、カメラを止める", async () => {
    detect.mockResolvedValueOnce(["123"]).mockResolvedValue(["4901234567894"]);
    const onDetected = vi.fn();
    render(<ScanDialog open onClose={() => {}} onDetected={onDetected} />);

    await advance(1000);

    expect(getUserMedia).toHaveBeenCalledWith({
      video: { facingMode: "environment" },
      audio: false,
    });
    expect(onDetected).toHaveBeenCalledTimes(1);
    expect(onDetected).toHaveBeenCalledWith("4901234567894");
    expect(stop).toHaveBeenCalled();
    expect(detect).toHaveBeenCalledTimes(2);
  });

  it("閉じるとカメラを止める", async () => {
    detect.mockResolvedValue([]);
    const onClose = vi.fn();
    const { rerender } = render(<ScanDialog open onClose={onClose} onDetected={() => {}} />);
    await advance(300);

    await userEvent
      .setup({ advanceTimers: vi.advanceTimersByTime })
      .click(screen.getByRole("button", { name: "閉じる" }));
    expect(onClose).toHaveBeenCalled();

    rerender(<ScanDialog open={false} onClose={onClose} onDetected={() => {}} />);
    expect(stop).toHaveBeenCalled();
  });

  it("アンマウントでカメラを止める", async () => {
    detect.mockResolvedValue([]);
    const { unmount } = render(<ScanDialog open onClose={() => {}} onDetected={() => {}} />);
    await advance(300);

    unmount();

    expect(stop).toHaveBeenCalled();
  });

  it("止めた後に検出が返っても onDetected を呼ばない", async () => {
    let resolveDetect: (v: string[]) => void = () => {};
    detect.mockReturnValue(new Promise<string[]>((r) => (resolveDetect = r)));
    const onDetected = vi.fn();
    const { unmount } = render(<ScanDialog open onClose={() => {}} onDetected={onDetected} />);
    await advance(300);

    unmount();
    resolveDetect(["4901234567894"]);
    await advance(300);

    expect(onDetected).not.toHaveBeenCalled();
  });

  it("起動前に閉じられたら、遅れて届いたカメラを止める", async () => {
    let resolveStream: (v: unknown) => void = () => {};
    getUserMedia.mockReturnValue(new Promise((r) => (resolveStream = r)));
    const { unmount } = render(<ScanDialog open onClose={() => {}} onDetected={() => {}} />);
    await advance(100);

    unmount();
    expect(stop).not.toHaveBeenCalled();
    resolveStream({ getTracks: () => [{ stop }] });
    await advance(100);

    expect(stop).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["NotAllowedError", "カメラの使用が許可されていません"],
    ["NotFoundError", "カメラが見つかりません"],
    ["AbortError", "カメラを起動できませんでした"],
  ])("getUserMedia が %s のとき文言を表示する", async (name, message) => {
    getUserMedia.mockRejectedValue(new DOMException("", name));
    render(<ScanDialog open onClose={() => {}} onDetected={() => {}} />);

    await advance(100);

    expect(screen.getByText(message)).toBeTruthy();
  });

  it("play() が NotAllowedError で失敗しても権限の文言は出さない", async () => {
    HTMLMediaElement.prototype.play = vi
      .fn()
      .mockRejectedValue(new DOMException("", "NotAllowedError"));
    detect.mockResolvedValue([]);
    render(<ScanDialog open onClose={() => {}} onDetected={() => {}} />);

    await advance(500);

    expect(screen.queryByText("カメラの使用が許可されていません")).toBeNull();
    expect(screen.queryByText("カメラを起動できませんでした")).toBeNull();
    expect(detect).toHaveBeenCalled();
  });

  it("検出器の作成に失敗したら起動できない旨を表示する", async () => {
    vi.mocked(createJanDetector).mockRejectedValueOnce(new Error("wasm"));
    render(<ScanDialog open onClose={() => {}} onDetected={() => {}} />);

    await advance(100);

    expect(screen.getByText("カメラを起動できませんでした")).toBeTruthy();
    expect(stop).toHaveBeenCalled();
  });

  it("カメラの起動を待たずに検出器の準備を始める", async () => {
    getUserMedia.mockReturnValue(new Promise(() => {}));
    render(<ScanDialog open onClose={() => {}} onDetected={() => {}} />);

    await advance(100);

    expect(createJanDetector).toHaveBeenCalled();
  });

  it("検出器の準備中はその旨を出し、準備ができたら枠の案内に変える", async () => {
    let resolveDetector: (v: { detect: typeof detect }) => void = () => {};
    vi.mocked(createJanDetector).mockReturnValueOnce(
      new Promise((r) => (resolveDetector = r)),
    );
    detect.mockResolvedValue([]);
    render(<ScanDialog open onClose={() => {}} onDetected={() => {}} />);
    await advance(100);

    expect(screen.getByText("読み取りの準備中…")).toBeTruthy();
    expect(screen.queryByText("バーコードを枠に合わせてください")).toBeNull();

    resolveDetector({ detect });
    await advance(100);

    expect(screen.getByText("バーコードを枠に合わせてください")).toBeTruthy();
    expect(screen.queryByText("読み取りの準備中…")).toBeNull();
  });

  it("navigator.mediaDevices が無ければ起動できない旨を表示する", async () => {
    vi.stubGlobal("navigator", { ...navigator, mediaDevices: undefined });
    render(<ScanDialog open onClose={() => {}} onDetected={() => {}} />);

    await advance(100);

    expect(screen.getByText("カメラを起動できませんでした")).toBeTruthy();
  });
});
