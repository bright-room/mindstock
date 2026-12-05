import { useEffect, useRef, useState } from "react";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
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
          await video.play();
        }
        const detector = await createJanDetector();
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
    };
  }, [open]);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="バーコードを読み取る"
      actions={
        <Button variant="ghost" onClick={onClose}>
          閉じる
        </Button>
      }
    >
      {error ? (
        <p className="text-sm text-status-out">{error}</p>
      ) : (
        <>
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            className="aspect-video w-full rounded-card bg-ink object-cover"
          />
          <p className="mt-2 text-sm text-ink-sub">バーコードを枠に合わせてください</p>
        </>
      )}
    </Dialog>
  );
}
