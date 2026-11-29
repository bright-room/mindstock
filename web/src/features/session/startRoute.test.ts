import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/client";
import { sessionView, startRoute } from "./useSession";

describe("startRoute", () => {
  it("未認証なら /welcome", () => {
    expect(startRoute({ authenticated: false })).toBe("/welcome");
  });
  it("認証済みで未登録なら /onboarding", () => {
    expect(startRoute({ authenticated: true, session: { status: "unregistered" } })).toBe(
      "/onboarding",
    );
  });
  it("登録済みなら /", () => {
    expect(startRoute({ authenticated: true, session: { status: "registered" } })).toBe("/");
  });
  it("登録済みで世帯が 0 件なら /need-household", () => {
    expect(
      startRoute({ authenticated: true, session: { status: "registered" }, householdCount: 0 }),
    ).toBe("/need-household");
  });
  it("登録済みで世帯が 1 件なら /", () => {
    expect(
      startRoute({ authenticated: true, session: { status: "registered" }, householdCount: 1 }),
    ).toBe("/");
  });
});

describe("sessionView", () => {
  it("読み込み中", () => {
    expect(sessionView({ isPending: true, data: undefined, error: null })).toEqual({
      kind: "loading",
    });
  });
  it("データが無く 401 以外で失敗したらエラー", () => {
    expect(
      sessionView({ isPending: false, data: undefined, error: new ApiError(500, "internal", "x") }),
    ).toEqual({ kind: "error" });
  });
  it("401 は onUnauthorized が遷移させるので読み込み中のまま", () => {
    expect(
      sessionView({
        isPending: false,
        data: undefined,
        error: new ApiError(401, "unauthorized", "x"),
      }),
    ).toEqual({ kind: "loading" });
  });
  it("データがあれば再取得の失敗は無視して現在の分岐を保つ", () => {
    expect(
      sessionView({
        isPending: false,
        data: { authenticated: true, status: "registered" },
        error: new ApiError(500, "internal", "x"),
      }),
    ).toEqual({ kind: "route", route: "/" });
  });
});
