import Chip from "@mui/material/Chip";
import TextField from "@mui/material/TextField";
import { useState } from "react";
import { COMMON_UNITS } from "./units";

type Props = { value: string; onChange: (value: string) => void };

export function UnitField({ value, onChange }: Props) {
  const [other, setOther] = useState(!COMMON_UNITS.includes(value));
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {COMMON_UNITS.map((unit) => (
          <Chip
            key={unit}
            label={unit}
            color={!other && value === unit ? "primary" : "default"}
            onClick={() => {
              setOther(false);
              onChange(unit);
            }}
          />
        ))}
        <Chip
          label="その他(自由入力)"
          color={other ? "primary" : "default"}
          onClick={() => {
            setOther(true);
            onChange("");
          }}
        />
      </div>
      {other && (
        <TextField
          label="単位"
          size="small"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </div>
  );
}
