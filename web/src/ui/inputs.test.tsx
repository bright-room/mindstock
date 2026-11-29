import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

  it("RadioGroup は選択で onChange を呼ぶ", async () => {
    const onChange = vi.fn();
    render(
      <RadioGroup
        label="権限"
        value="a"
        onChange={onChange}
        options={[
          { value: "a", label: "メンバー" },
          { value: "b", label: "オーナー", description: "全部できる" },
        ]}
      />,
    );
    expect(screen.getByRole("radio", { name: /メンバー/ }).getAttribute("aria-checked")).toBe(
      "true",
    );
    await userEvent.click(screen.getByRole("radio", { name: /オーナー/ }));
    expect(onChange).toHaveBeenCalledWith("b");
  });

  it("Checkbox をクリックすると onCheckedChange(true)", async () => {
    const onCheckedChange = vi.fn();
    render(<Checkbox checked={false} onCheckedChange={onCheckedChange} label="牛乳" />);
    await userEvent.click(screen.getByRole("checkbox", { name: "牛乳" }));
    expect(onCheckedChange).toHaveBeenCalledWith(true);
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
});
