const MAX_SIDE = 512;
const QUALITY = 0.85;

// 送る前にクライアントで縮小する(スマホ写真の 8 MiB 超・EXIF の向き・HEIC への対策)。
// 縮小できない環境や失敗時は原ファイルをそのまま返し、判断はサーバに任せる。
export async function prepareImage(file: File): Promise<Blob> {
  if (typeof createImageBitmap !== "function") {
    return file;
  }
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", QUALITY),
    );
    return blob ?? file;
  } catch {
    return file;
  }
}
