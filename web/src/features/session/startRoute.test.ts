import { describe, expect, it } from "vitest";
import { startRoute } from "./useSession";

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
});
