import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ponyfillCtor = vi.fn();
const prepareZXingModule = vi.fn();

vi.mock("barcode-detector/ponyfill", () => ({
  BarcodeDetector: class {
    constructor(options: unknown) {
      ponyfillCtor(options);
    }
    async detect() {
      return [{ rawValue: "4901234567894" }];
    }
  },
  prepareZXingModule,
}));
vi.mock("zxing-wasm/reader/zxing_reader.wasm?url", () => ({
  default: "/assets/zxing_reader.wasm",
}));

// 検出器を使い回すので、テストごとにモジュールを読み直す
async function createJanDetector() {
  const mod = await import("./detector");
  return mod.createJanDetector();
}

const video = {} as HTMLVideoElement;

function stubNativeDetector(formats: string[]) {
  const nativeCtor = vi.fn();
  class Native {
    static getSupportedFormats = async () => formats;
    constructor(options: unknown) {
      nativeCtor(options);
    }
    async detect() {
      return [{ rawValue: "4901234567894" }];
    }
  }
  vi.stubGlobal("BarcodeDetector", Native);
  return nativeCtor;
}

describe("createJanDetector", () => {
  beforeEach(() => {
    vi.resetModules();
    ponyfillCtor.mockClear();
    prepareZXingModule.mockClear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("標準の BarcodeDetector が ean_13 と ean_8 に対応していればそれを使う", async () => {
    const nativeCtor = stubNativeDetector(["ean_13", "ean_8", "qr_code"]);

    const detector = await createJanDetector();

    expect(nativeCtor).toHaveBeenCalledWith({ formats: ["ean_13", "ean_8"] });
    expect(ponyfillCtor).not.toHaveBeenCalled();
    expect(await detector.detect(video)).toEqual(["4901234567894"]);
  });

  it("標準が無ければ ponyfill を使う", async () => {
    vi.stubGlobal("BarcodeDetector", undefined);

    const detector = await createJanDetector();

    expect(ponyfillCtor).toHaveBeenCalledWith({ formats: ["ean_13", "ean_8"] });
    expect(prepareZXingModule).toHaveBeenCalledWith({
      overrides: { locateFile: expect.any(Function) },
      fireImmediately: true,
    });
    const { overrides } = prepareZXingModule.mock.calls[0][0];
    expect(overrides.locateFile("zxing_reader.wasm", "/x/")).toBe("/assets/zxing_reader.wasm");
    expect(overrides.locateFile("other.js", "/x/")).toBe("/x/other.js");
    expect(await detector.detect(video)).toEqual(["4901234567894"]);
  });

  it("標準が EAN に対応していなければ ponyfill を使う", async () => {
    const nativeCtor = stubNativeDetector(["qr_code"]);

    await createJanDetector();

    expect(nativeCtor).not.toHaveBeenCalled();
    expect(ponyfillCtor).toHaveBeenCalledWith({ formats: ["ean_13", "ean_8"] });
  });

  it("対応形式を取得できなければ ponyfill を使う", async () => {
    class Native {
      static getSupportedFormats = async () => {
        throw new Error("boom");
      };
    }
    vi.stubGlobal("BarcodeDetector", Native);

    await createJanDetector();

    expect(ponyfillCtor).toHaveBeenCalledWith({ formats: ["ean_13", "ean_8"] });
  });

  it("WASM の準備に失敗したら reject する", async () => {
    vi.stubGlobal("BarcodeDetector", undefined);
    prepareZXingModule.mockRejectedValueOnce(new Error("wasm"));

    await expect(createJanDetector()).rejects.toThrow("wasm");
  });

  it("ponyfill の検出器は 2 回目から作り直さない", async () => {
    vi.stubGlobal("BarcodeDetector", undefined);
    const { createJanDetector: create } = await import("./detector");

    await create();
    await create();

    expect(prepareZXingModule).toHaveBeenCalledTimes(1);
    expect(ponyfillCtor).toHaveBeenCalledTimes(1);
  });

  it("WASM の準備に失敗したら、次に開いたときに作り直す", async () => {
    vi.stubGlobal("BarcodeDetector", undefined);
    prepareZXingModule.mockRejectedValueOnce(new Error("wasm"));
    const { createJanDetector: create } = await import("./detector");

    await expect(create()).rejects.toThrow("wasm");
    const detector = await create();

    expect(prepareZXingModule).toHaveBeenCalledTimes(2);
    expect(await detector.detect(video)).toEqual(["4901234567894"]);
  });
});
