import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Checkbox } from "./Checkbox";
import { QuantityStepper } from "./QuantityStepper";
import { RadioGroup } from "./RadioGroup";
import { TextField } from "./TextField";
import { ViewToggle } from "./ViewToggle";

afterEach(cleanup);

describe("入力部品", () => {
  it("TextField は label で見つかり、error を aria-invalid / aria-describedby で伝える", () => {
    render(<TextField label="世帯名" error="入力してください" />);
    const input = screen.getByLabelText("世帯名");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const id = input.getAttribute("aria-describedby");
    expect(id).toBeTruthy();
    expect(document.getElementById(id as string)?.textContent).toBe("入力してください");
  });

  function StatefulRadio() {
    const [value, setValue] = useState<"a" | "b">("a");
    return (
      <RadioGroup
        label="権限"
        value={value}
        onChange={setValue}
        options={[
          { value: "a", label: "メンバー" },
          { value: "b", label: "オーナー", description: "全部できる" },
        ]}
      />
    );
  }

  it("RadioGroup は選択すると aria-checked が移る", async () => {
    render(<StatefulRadio />);
    const first = screen.getByRole("radio", { name: /メンバー/ });
    const second = screen.getByRole("radio", { name: /オーナー/ });
    expect(first.getAttribute("aria-checked")).toBe("true");
    await userEvent.click(second);
    expect(second.getAttribute("aria-checked")).toBe("true");
    expect(first.getAttribute("aria-checked")).toBe("false");
  });

  it("RadioGroup は矢印キーで選択が移る", async () => {
    render(<StatefulRadio />);
    await userEvent.tab();
    await userEvent.keyboard("{ArrowDown>}");
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: /オーナー/ }).getAttribute("aria-checked")).toBe(
        "true",
      ),
    );
    await userEvent.keyboard("{/ArrowDown}");
  });

  it("Checkbox をクリックすると onCheckedChange(true)", async () => {
    const onCheckedChange = vi.fn();
    render(<Checkbox checked={false} onCheckedChange={onCheckedChange} label="牛乳" />);
    await userEvent.click(screen.getByRole("checkbox", { name: "牛乳" }));
    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });

  it("ラベル付きと hideLabel のチェックボックスは、チェック後に枠(子の span)がチェック色の対象になる", async () => {
    function Demo({ hideLabel }: { hideLabel?: boolean }) {
      const [checked, setChecked] = useState(false);
      return <Checkbox checked={checked} onCheckedChange={setChecked} label="牛乳" hideLabel={hideLabel} />;
    }
    for (const hideLabel of [false, true]) {
      render(<Demo hideLabel={hideLabel} />);
      const root = screen.getByRole("checkbox", { name: "牛乳" });
      await userEvent.click(root);
      expect(root.getAttribute("data-state")).toBe("checked");
      expect(root.className).toContain("group");
      expect(root.querySelector("span")?.className).toContain("group-data-[state=checked]:bg-primary");
      cleanup();
    }
  });

  it("ViewToggle は aria-pressed を持ち、クリックで onChange", () => {
    const onChange = vi.fn();
    render(<ViewToggle value="list" onChange={onChange} />);
    const grid = screen.getByRole("button", { name: "グリッド" });
    expect(grid.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(grid);
    expect(onChange).toHaveBeenCalledWith("grid");
  });

  it("QuantityStepper は下限で「減らす」が disabled", () => {
    render(<QuantityStepper value={0} min={0} onChange={() => {}} />);
    expect((screen.getByRole("button", { name: "減らす" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("QuantityStepper は上限で「増やす」が disabled", () => {
    render(<QuantityStepper value={5} min={0} max={5} onChange={() => {}} />);
    expect((screen.getByRole("button", { name: "増やす" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});
