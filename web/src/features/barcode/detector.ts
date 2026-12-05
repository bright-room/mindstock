// JAN は EAN-13 / EAN-8 だけを読む
const FORMATS = ["ean_13", "ean_8"] as const;

export type JanDetector = {
  // 検出した生の文字列(未検証)を返す
  detect(source: HTMLVideoElement): Promise<string[]>;
};

type DetectorLike = {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
};

type NativeBarcodeDetector = {
  new (options: { formats: string[] }): DetectorLike;
  getSupportedFormats(): Promise<string[]>;
};

function wrap(detector: DetectorLike): JanDetector {
  return {
    async detect(source) {
      const results = await detector.detect(source);
      return results.map((r) => r.rawValue);
    },
  };
}

// 標準の BarcodeDetector が EAN に対応していればそれを、無ければ ponyfill(WASM)を使う
export async function createJanDetector(): Promise<JanDetector> {
  // TS の lib に標準 API の型が無いので unknown 経由で取り出す
  const Native = (globalThis as unknown as { BarcodeDetector?: NativeBarcodeDetector })
    .BarcodeDetector;
  if (Native) {
    // 対応形式を取れないときは ponyfill に切り替える
    const supported = await Native.getSupportedFormats().catch(() => [] as string[]);
    if (FORMATS.every((f) => supported.includes(f))) {
      return wrap(new Native({ formats: [...FORMATS] }));
    }
  }

  ponyfill ??= loadPonyfill().catch((e: unknown) => {
    // 失敗したまま使い回さず、次に開いたときに作り直す
    ponyfill = null;
    throw e;
  });
  return ponyfill;
}

// WASM の取得とコンパイルは重いので、一度作った ponyfill の検出器を使い回す
let ponyfill: Promise<JanDetector> | null = null;

async function loadPonyfill(): Promise<JanDetector> {
  // ponyfill と WASM は初期バンドルに入れないよう、使うときに動的 import する
  const [{ BarcodeDetector, prepareZXingModule }, wasm] = await Promise.all([
    import("barcode-detector/ponyfill"),
    import("zxing-wasm/reader/zxing_reader.wasm?url"),
  ]);
  const wasmUrl = wasm.default;
  // WASM は CDN ではなく自前のアセットから配る
  // WASM の読み込みに失敗したらここで reject させる
  await prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) =>
        path.endsWith(".wasm") ? wasmUrl : prefix + path,
    },
    fireImmediately: true,
  });
  return wrap(new BarcodeDetector({ formats: [...FORMATS] }));
}
