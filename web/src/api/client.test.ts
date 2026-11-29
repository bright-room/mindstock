import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, createApi } from "./client";

function stubFetch(response: Response) {
  const fetchMock = vi.fn().mockResolvedValue(response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createApi", () => {
  it("attaches bearer token", async () => {
    const fetchMock = stubFetch(json(200, { status: "registered" }));
    const api = createApi(
      async () => "t",
      () => {},
    );

    await api.GET("/api/session");

    const request = fetchMock.mock.calls[0][0] as Request;
    expect(request.headers.get("Authorization")).toBe("Bearer t");
  });

  it("calls onUnauthorized on 401", async () => {
    stubFetch(json(401, { code: "unauthorized", message: "no" }));
    const onUnauthorized = vi.fn();
    const api = createApi(async () => "t", onUnauthorized);

    const error = await api.GET("/api/session").catch((e: unknown) => e);

    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(401);
  });

  it("getToken が投げたらリクエストを送らずに失敗する", async () => {
    const fetchMock = stubFetch(json(200, { status: "registered" }));
    const onUnauthorized = vi.fn();
    const api = createApi(() => Promise.reject(new TypeError("Failed to fetch")), onUnauthorized);

    await expect(api.GET("/api/session")).rejects.toThrow("Failed to fetch");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it("maps error body", async () => {
    stubFetch(json(409, { code: "conflict", message: "x" }));
    const api = createApi(
      async () => "t",
      () => {},
    );

    const error = await api
      .POST("/api/residents", { body: { displayName: "a" } })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe("conflict");
    expect((error as ApiError).status).toBe(409);
    expect((error as ApiError).message).toBe("x");
  });
});
