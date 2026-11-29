import { describe, expect, it } from "vitest";
import { pickActive, type Household } from "./activeHousehold";

function household(id: string): Household {
  return { id, name: `世帯${id}`, myRole: "owner", members: [] };
}

describe("pickActive", () => {
  const list = [household("a"), household("b")];
  it("保存 ID が一覧にあればその世帯", () => {
    expect(pickActive(list, "b")?.id).toBe("b");
  });
  it("保存 ID が一覧に無ければ先頭", () => {
    expect(pickActive(list, "zzz")?.id).toBe("a");
  });
  it("保存値が null なら先頭", () => {
    expect(pickActive(list, null)?.id).toBe("a");
  });
  it("不正な文字列なら先頭", () => {
    expect(pickActive(list, "{broken")?.id).toBe("a");
  });
  it("一覧が空なら null", () => {
    expect(pickActive([], "a")).toBeNull();
  });
});
