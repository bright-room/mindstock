import { fetchEventSource } from "@microsoft/fetch-event-source";
import type { components } from "../api/schema.gen";

type ProductEventData = components["schemas"]["ProductEventData"];

export type HouseholdEvent =
  | { type: "stock.changed"; productId: string }
  | { type: "product.changed"; productId: string }
  | { type: "household.changed" }
  | { type: "membership.revoked" };

export type HouseholdEventHandlers = {
  onEvent: (e: HouseholdEvent) => void;
  onReconnect: () => void;
  /** 接続時に 403/404 で世帯の外にいると分かったとき(revoked を取りこぼした場合など)。 */
  onGone: () => void;
};

/** 世帯のイベントを購読する。戻り値の関数で切断する。 */
export type ConnectHouseholdEvents = (
  householdId: string,
  handlers: HouseholdEventHandlers,
) => () => void;

const initialDelayMs = 1000;
const maxDelayMs = 30000;

/** 再接続までの待ち時間。1 秒から倍々で、上限は 30 秒。 */
export function nextRetryDelay(previous: number | null): number {
  if (previous === null) return initialDelayMs;
  return Math.min(previous * 2, maxDelayMs);
}

/** 再試行せずに止めるためのエラー。 */
class StopError extends Error {}
/** サーバが正常に閉じたあと、再接続させるためのエラー。 */
class RetryError extends Error {}

function parseEvent(name: string, data: string): HouseholdEvent | null {
  switch (name) {
    case "stock.changed":
    case "product.changed": {
      const { productId } = JSON.parse(data) as ProductEventData;
      return { type: name, productId };
    }
    case "household.changed":
    case "membership.revoked":
      return { type: name };
    default:
      return null;
  }
}

export function createHouseholdEvents(
  getToken: () => Promise<string | null>,
  onUnauthorized: () => void,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): ConnectHouseholdEvents {
  return (householdId, handlers) => {
    const controller = new AbortController();
    const url = `${window.location.origin}/api/households/${householdId}/events`;
    let delay: number | null = null;
    let connectedBefore = false;

    // ライブラリは headers を最初の 1 回しか評価しないので、毎回ここでトークンを付ける
    const fetchWithToken: typeof fetch = async (input, init) => {
      const token = await getToken();
      const headers = new Headers(init?.headers);
      if (token !== null) headers.set("Authorization", `Bearer ${token}`);
      return fetchImpl(input, { ...init, headers });
    };

    fetchEventSource(url, {
      openWhenHidden: true,
      fetch: fetchWithToken,
      signal: controller.signal,
      async onopen(res) {
        if (res.status === 401) {
          onUnauthorized();
          throw new StopError("unauthorized");
        }
        // 403/404 は世帯の外にいる。membership.revoked を取りこぼしたときもここに来るので知らせてから止める
        if (res.status === 403 || res.status === 404) {
          handlers.onGone();
          throw new StopError(`status ${res.status}`);
        }
        // 4xx は止める。5xx(デプロイ中のプロキシの 502/503 など)や想定外の応答は一時的な失敗として再試行する
        if (res.status >= 400 && res.status < 500) {
          throw new StopError(`status ${res.status}`);
        }
        if (!res.ok) throw new Error(`status ${res.status}`);
        if (!res.headers.get("content-type")?.includes("text/event-stream")) {
          throw new Error("unexpected content-type");
        }
        delay = null;
        if (connectedBefore) handlers.onReconnect();
        connectedBefore = true;
      },
      onmessage(msg) {
        const event = parseEvent(msg.event, msg.data);
        if (event !== null) handlers.onEvent(event);
      },
      // サーバが正常に閉じるとライブラリは再接続しないので、投げて onerror 経由で再試行させる
      onclose() {
        throw new RetryError("closed");
      },
      onerror(err) {
        if (err instanceof StopError) throw err;
        delay = nextRetryDelay(delay);
        return delay;
      },
    }).catch(() => {
      // 止める用のエラーは、ここで握りつぶす(状態は呼び出し側に通知済み)
    });

    return () => controller.abort();
  };
}

export const noopEvents: ConnectHouseholdEvents = () => () => {};
