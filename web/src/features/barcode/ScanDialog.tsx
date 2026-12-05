import { useEffect, useRef, useState } from "react";
import { Button } from "../../ui/Button";
import { Sheet } from "../../ui/Sheet";
import { parseJan } from "../catalog/jan";
import { createJanDetector } from "./detector";

type Props = {
  open: boolean;
  onClose: () => void;
  onDetected: (jan: string) => void;
};

const INTERVAL_MS = 200;

function errorMessage(e: unknown): string {
  if (e instanceof DOMException) {
    if (e.name === "NotAllowedError") {
      return "カメラの使用が許可されていません";
    }
    if (e.name === "NotFoundError") {
      return "カメラが見つかりません";
    }
  }
  return "カメラを起動できませんでした";
}

export function ScanDialog({ open, onClose, onDetected }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  // 検出ループは onDetected の差し替えで作り直さない
  const onDetectedRef = useRef(onDetected);
  useEffect(() => {
    onDetectedRef.current = onDetected;
  }, [onDetected]);

  useEffect(() => {
    if (!open) {
      return;
    }
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const stop = () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
    };

    // 初回は WASM の取得に時間がかかるので、カメラの起動を待たずに準備を始める
    const detectorPromise = createJanDetector();
    // カメラの起動に先に失敗したときに、未処理の reject にしない
    detectorPromise.catch(() => {});

    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("mediaDevices unavailable");
        }
        const s = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
          audio: false,
        });
        if (stopped) {
          // 起動待ちの間に閉じられたので、届いたカメラをすぐ止める
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        const video = videoRef.current;
        if (video) {
          video.srcObject = s;
          // 再生の失敗はカメラの権限とは別物。autoPlay に任せて無視する
          void video.play().catch(() => {});
        }
        const detector = await detectorPromise;
        if (stopped) {
          return;
        }
        setReady(true);
        const tick = async () => {
          if (stopped || !videoRef.current) {
            return;
          }
          // 映像が未準備などの一時的な失敗は次の周期で再試行する
          const values = await detector.detect(videoRef.current).catch(() => [] as string[]);
          if (stopped) {
            return;
          }
          const jan = values.map(parseJan).find((v) => v !== null);
          if (jan) {
            stop();
            onDetectedRef.current(jan);
            return;
          }
          timer = setTimeout(tick, INTERVAL_MS);
        };
        timer = setTimeout(tick, INTERVAL_MS);
      } catch (e) {
        if (stopped) {
          return;
        }
        stop();
        setError(errorMessage(e));
      }
    };
    void start();

    return () => {
      stop();
      setError(null);
      setReady(false);
    };
  }, [open]);

  return (
    <Sheet open={open} onClose={onClose} title="バーコードを読み取る">
      {error ? (
        <p className="text-sm text-status-out">{error}</p>
      ) : (
        <>
          <div className="relative">
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              className="aspect-[3/4] max-h-[60vh] w-full rounded-card bg-ink object-cover"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 top-1/2 h-1/4 w-4/5 -translate-x-1/2 -translate-y-1/2 rounded-card border-2 border-white"
            />
          </div>
          <p className="mt-2 text-sm text-ink-sub">
            {ready ? "バーコードを枠に合わせてください" : "読み取りの準備中…"}
          </p>
        </>
      )}
      <div className="mt-4 flex justify-end">
        <Button variant="ghost" onClick={onClose}>
          閉じる
        </Button>
      </div>
    </Sheet>
  );
}
