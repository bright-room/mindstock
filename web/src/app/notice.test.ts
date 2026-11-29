import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { clearNotice, showNotice, useNotice } from "./notice";

afterEach(() => {
  cleanup();
  clearNotice();
});

describe("notice", () => {
  it("showNotice で購読者に通知が届き、clearNotice で消える", () => {
    const { result } = renderHook(() => useNotice());
    expect(result.current).toBeNull();
    act(() => showNotice("こんにちは"));
    expect(result.current).toBe("こんにちは");
    act(() => clearNotice());
    expect(result.current).toBeNull();
  });
});
