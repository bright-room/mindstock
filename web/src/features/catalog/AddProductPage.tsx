import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemText from "@mui/material/ListItemText";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { ApiError } from "../../api/client";
import type { components } from "../../api/schema.gen";
import { useApp } from "../../app/AppProviders";
import { showNotice } from "../../app/notice";
import { parseJan } from "./jan";
import { UnitField } from "./UnitField";
import { useAddCustomProduct, useAdoptProduct } from "./useProducts";

type CatalogItem = components["schemas"]["CatalogItem"];

const DEBOUNCE_MS = 300;
const SEARCH_LIMIT = 20;
const MAX_NAME_LENGTH = 60;
const MAX_UNIT_LENGTH = 10;
const MAX_MINIMUM_STOCK = 2147483647;
const GENERIC_ERROR = "エラーが発生しました";

type Step =
  | { kind: "search" }
  | { kind: "lookup"; jan: string }
  | { kind: "adopt"; item: CatalogItem }
  | { kind: "custom"; name: string; jan: string | null };

const length = (text: string) => Array.from(text.trim()).length;

function parseMinimumStock(text: string): number | null {
  if (!/^[0-9]+$/.test(text.trim())) {
    return null;
  }
  const value = Number(text);
  return value <= MAX_MINIMUM_STOCK ? value : null;
}

// 単位・最低在庫・画像の注記は採用 / 独自追加で共通。
function ProductForm(props: {
  title: string;
  submitLabel: string;
  submitDisabled: boolean;
  unit: string;
  onUnitChange: (unit: string) => void;
  minimumStock: string;
  onMinimumStockChange: (value: string) => void;
  onSubmit: () => void;
  onBack: () => void;
  children: React.ReactNode;
}) {
  const unitOk = length(props.unit) >= 1 && length(props.unit) <= MAX_UNIT_LENGTH;
  const valid = unitOk && parseMinimumStock(props.minimumStock) !== null;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (valid && !props.submitDisabled) {
      props.onSubmit();
    }
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Button type="button" onClick={props.onBack} className="self-start">
        戻る
      </Button>
      <Typography variant="h6" component="h2">
        {props.title}
      </Typography>
      {props.children}
      <UnitField value={props.unit} onChange={props.onUnitChange} />
      <TextField
        label="最低在庫"
        type="number"
        value={props.minimumStock}
        onChange={(event) => props.onMinimumStockChange(event.target.value)}
        helperText="これ以下で買い物リストへ"
        slotProps={{ htmlInput: { min: 0, inputMode: "numeric" } }}
      />
      <Typography variant="caption">画像は追加後、商品マスタの編集から設定できます。</Typography>
      <Button type="submit" variant="contained" disabled={!valid || props.submitDisabled}>
        {props.submitLabel}
      </Button>
    </form>
  );
}

function AdoptForm({
  householdId,
  item,
  onBack,
  onDone,
}: {
  householdId: string;
  item: CatalogItem;
  onBack: () => void;
  onDone: () => void;
}) {
  const adopt = useAdoptProduct(householdId);
  const [unit, setUnit] = useState("個");
  const [minimumStock, setMinimumStock] = useState("1");
  const submit = async () => {
    const stock = parseMinimumStock(minimumStock);
    if (stock === null) {
      return;
    }
    try {
      await adopt.mutateAsync({
        catalogItemId: item.id,
        unit: unit.trim(),
        minimumStock: stock,
      });
      showNotice(`「${item.name}」を追加しました`);
      onDone();
    } catch (error) {
      showNotice(
        error instanceof ApiError && error.status === 409
          ? "このJANコードの商品はすでに在庫にあります。"
          : GENERIC_ERROR,
      );
    }
  };
  return (
    <ProductForm
      title="世帯に採用する"
      submitLabel="この世帯に採用する"
      submitDisabled={adopt.isPending}
      unit={unit}
      onUnitChange={setUnit}
      minimumStock={minimumStock}
      onMinimumStockChange={setMinimumStock}
      onSubmit={() => void submit()}
      onBack={onBack}
    >
      <TextField
        label="商品名"
        value={item.name}
        helperText="商品マスタに登録された商品名です。"
        slotProps={{ input: { readOnly: true } }}
      />
    </ProductForm>
  );
}

function CustomForm({
  householdId,
  initialName,
  jan,
  onBack,
  onDone,
}: {
  householdId: string;
  initialName: string;
  jan: string | null;
  onBack: () => void;
  onDone: () => void;
}) {
  const add = useAddCustomProduct(householdId);
  const [name, setName] = useState(initialName);
  const [unit, setUnit] = useState("個");
  const [minimumStock, setMinimumStock] = useState("1");
  const nameOk = length(name) >= 1 && length(name) <= MAX_NAME_LENGTH;
  const submit = async () => {
    const stock = parseMinimumStock(minimumStock);
    if (stock === null) {
      return;
    }
    const trimmed = name.trim();
    try {
      await add.mutateAsync({
        name: trimmed,
        unit: unit.trim(),
        minimumStock: stock,
        ...(jan === null ? {} : { jan }),
      });
      showNotice(`「${trimmed}」を追加しました`);
      onDone();
    } catch (error) {
      showNotice(
        error instanceof ApiError && error.status === 409
          ? "このJANコードの商品はすでに在庫にあります。"
          : GENERIC_ERROR,
      );
    }
  };
  return (
    <ProductForm
      title="世帯に追加する"
      submitLabel="この世帯に追加する"
      submitDisabled={!nameOk || add.isPending}
      unit={unit}
      onUnitChange={setUnit}
      minimumStock={minimumStock}
      onMinimumStockChange={setMinimumStock}
      onSubmit={() => void submit()}
      onBack={onBack}
    >
      <TextField
        label="商品名"
        value={name}
        onChange={(event) => setName(event.target.value)}
        helperText="商品名は自由に変更できます。"
      />
      {jan !== null && (
        <div>
          <Typography variant="caption">JANコード</Typography>
          <Typography className="font-mono">{jan}</Typography>
        </div>
      )}
    </ProductForm>
  );
}

function SearchStep({
  input,
  onInputChange,
  onSelect,
  onCustom,
  onLookup,
}: {
  input: string;
  onInputChange: (input: string) => void;
  onSelect: (item: CatalogItem) => void;
  onCustom: (name: string) => void;
  onLookup: (jan: string) => void;
}) {
  const { api } = useApp();
  const [debounced, setDebounced] = useState(input.trim());

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(input.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [input]);

  const jan = parseJan(debounced);
  const searching = debounced !== "" && jan === null;
  const results = useQuery({
    queryKey: ["catalog-search", debounced],
    enabled: searching,
    queryFn: async (): Promise<CatalogItem[]> => {
      const { data } = await api.GET("/api/catalog/items", {
        params: { query: { q: debounced, limit: SEARCH_LIMIT } },
      });
      if (data === undefined) {
        throw new Error("empty response");
      }
      return data.items;
    },
  });

  return (
    <div className="flex flex-col gap-4">
      <TextField
        value={input}
        onChange={(event) => onInputChange(event.target.value)}
        placeholder="商品名 または JANコードで検索"
        slotProps={{ htmlInput: { "aria-label": "商品を検索" } }}
        autoFocus
      />
      <Typography variant="caption">
        商品マスタから選ぶか、見つからない商品はその場で在庫に追加できます。単位や最低在庫はあとから変えられます。
      </Typography>
      <List>
        {jan !== null && (
          <ListItemButton onClick={() => onLookup(jan)}>
            <ListItemText primary={`JANコード「${jan}」で商品を探す`} />
          </ListItemButton>
        )}
        {searching &&
          (results.data ?? []).map((item) => (
            <ListItemButton key={item.id} onClick={() => onSelect(item)}>
              <ListItemText primary={item.name} secondary={item.jan} />
            </ListItemButton>
          ))}
        {searching && (
          <ListItemButton onClick={() => onCustom(debounced)}>
            <ListItemText primary={`「${debounced}」を世帯に追加`} />
          </ListItemButton>
        )}
      </List>
    </div>
  );
}

type Props = { householdId: string; onBack: () => void; onDone: () => void };

export function AddProductPage({ householdId, onBack, onDone }: Props) {
  const { api } = useApp();
  const [step, setStep] = useState<Step>({ kind: "search" });
  // 戻ったときに検索語が残るよう、検索画面の外で持つ
  const [input, setInput] = useState("");

  const lookup = async (jan: string) => {
    setStep({ kind: "lookup", jan });
    // 照会中に戻られたら結果を捨てる
    const stillWaiting = (current: Step) => current.kind === "lookup" && current.jan === jan;
    try {
      const { data } = await api.GET("/api/catalog/items/by-jan/{jan}", {
        params: { path: { jan } },
      });
      if (data === undefined) {
        throw new Error("empty response");
      }
      setStep((current) => (stillWaiting(current) ? { kind: "adopt", item: data } : current));
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        setStep((current) => (stillWaiting(current) ? { kind: "custom", name: "", jan } : current));
        return;
      }
      showNotice(GENERIC_ERROR);
      setStep((current) => (stillWaiting(current) ? { kind: "search" } : current));
    }
  };

  const backToSearch = () => setStep({ kind: "search" });

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 p-4">
      <header className="flex items-center gap-2">
        <Button onClick={onBack}>ホームへ</Button>
        <Typography variant="h5" component="h1">
          商品を追加
        </Typography>
      </header>
      {step.kind === "search" && (
        <SearchStep
          input={input}
          onInputChange={setInput}
          onSelect={(item) => setStep({ kind: "adopt", item })}
          onCustom={(name) => setStep({ kind: "custom", name, jan: null })}
          onLookup={(jan) => void lookup(jan)}
        />
      )}
      {step.kind === "lookup" && (
        <div className="flex items-center gap-3">
          <CircularProgress size={20} />
          <Typography>JANコードから商品情報を取得中…</Typography>
        </div>
      )}
      {step.kind === "adopt" && (
        <AdoptForm
          householdId={householdId}
          item={step.item}
          onBack={backToSearch}
          onDone={onDone}
        />
      )}
      {step.kind === "custom" && (
        <CustomForm
          householdId={householdId}
          initialName={step.name}
          jan={step.jan}
          onBack={backToSearch}
          onDone={onDone}
        />
      )}
    </main>
  );
}
