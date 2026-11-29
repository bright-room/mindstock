import { afterEach, describe, expect, it, vi } from "vitest";
import { prepareImage } from "./prepareImage";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const file = new File(["raw"], "photo.heic", { type: "image/heic" });

function stubCanvas(blob: Blob | null, hasContext = true) {
  const calls: string[] = [];
  const ctx = {
    fillStyle: "",
    fillRect: vi.fn(() => calls.push("fillRect")),
    drawImage: vi.fn(() => calls.push("drawImage")),
  };
  const toBlob = vi.fn((cb: (b: Blob | null) => void) => cb(blob));
  const canvas = { width: 0, height: 0, getContext: () => (hasContext ? ctx : null), toBlob };
  vi.spyOn(document, "createElement").mockReturnValue(canvas as unknown as HTMLElement);
  return { canvas, toBlob, ctx, calls };
}

function stubBitmap(width: number, height: number) {
  const createImageBitmap = vi.fn().mockResolvedValue({ width, height, close: vi.fn() });
  vi.stubGlobal("createImageBitmap", createImageBitmap);
  return createImageBitmap;
}

describe("prepareImage", () => {
  it("長辺を 512px に縮めて JPEG(品質 0.85)にする", async () => {
    const out = new Blob(["jpeg"], { type: "image/jpeg" });
    const createImageBitmap = stubBitmap(2000, 1000);
    const { canvas, toBlob } = stubCanvas(out);

    await expect(prepareImage(file)).resolves.toBe(out);

    expect(createImageBitmap).toHaveBeenCalledWith(file, { imageOrientation: "from-image" });
    expect(canvas.width).toBe(512);
    expect(canvas.height).toBe(256);
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), "image/jpeg", 0.85);
  });

  it("512px 以下なら拡大しない", async () => {
    stubBitmap(300, 200);
    const { canvas } = stubCanvas(new Blob(["jpeg"]));
    await prepareImage(file);
    expect(canvas.width).toBe(300);
    expect(canvas.height).toBe(200);
  });

  it("createImageBitmap が失敗したら元のファイルを返す", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn().mockRejectedValue(new Error("decode")));
    await expect(prepareImage(file)).resolves.toBe(file);
  });

  it("createImageBitmap が無ければ元のファイルを返す", async () => {
    vi.stubGlobal("createImageBitmap", undefined);
    await expect(prepareImage(file)).resolves.toBe(file);
  });

  it("描画の前に白で塗りつぶす(透過を黒にしない)", async () => {
    stubBitmap(300, 200);
    const { ctx, calls } = stubCanvas(new Blob(["jpeg"]));
    await prepareImage(file);
    expect(ctx.fillStyle).toBe("#fff");
    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 300, 200);
    expect(calls).toEqual(["fillRect", "drawImage"]);
  });

  it("2d コンテキストが取れなければ元のファイルを返す", async () => {
    stubBitmap(300, 200);
    const { toBlob } = stubCanvas(new Blob(["jpeg"]), false);
    await expect(prepareImage(file)).resolves.toBe(file);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it("toBlob が null なら元のファイルを返す", async () => {
    stubBitmap(100, 100);
    stubCanvas(null);
    await expect(prepareImage(file)).resolves.toBe(file);
  });
});
