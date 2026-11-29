import { useState } from "react";
import { Button } from "../../ui/Button";
import { TextField } from "../../ui/TextField";
import { COMMON_UNITS } from "./units";

type Props = { value: string; onChange: (value: string) => void };

export function UnitField({ value, onChange }: Props) {
  const [other, setOther] = useState(!COMMON_UNITS.includes(value));
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {COMMON_UNITS.map((unit) => {
          const selected = !other && value === unit;
          return (
            <Button
              key={unit}
              size="sm"
              variant={selected ? "primary" : "secondary"}
              aria-pressed={selected}
              onClick={() => {
                setOther(false);
                onChange(unit);
              }}
            >
              {unit}
            </Button>
          );
        })}
        <Button
          size="sm"
          variant={other ? "primary" : "secondary"}
          aria-pressed={other}
          onClick={() => {
            setOther(true);
            onChange("");
          }}
        >
          その他(自由入力)
        </Button>
      </div>
      {other && (
        <TextField label="単位" value={value} onChange={(event) => onChange(event.target.value)} />
      )}
    </div>
  );
}
