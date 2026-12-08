import { useQuery } from "@tanstack/react-query";
import { ScanBarcode } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError } from "../../api/client";
import type { components } from "../../api/schema.gen";
import { useApp } from "../../app/AppProviders";
import { showNotice } from "../../app/notice";
import { Button } from "../../ui/Button";
import { IconButton } from "../../ui/IconButton";
import { ListGroup, ListRow } from "../../ui/ListGroup";
import { PageHeader } from "../../ui/PageHeader";
import { SearchField } from "../../ui/SearchField";
import { Spinner } from "../../ui/Spinner";
import { TextField } from "../../ui/TextField";
import { ScanDialog } from "../barcode/ScanDialog";
import { ArchivedJanDialog } from "./ArchivedJanDialog";
import { parseJan } from "./jan";
import { isValidName, isValidUnit, parseMinimumStock } from "./productInput";
import { UnitField } from "./UnitField";
import { useJanConflict } from "./useJanConflict";
import { useAddCustomProduct, useAdoptProduct } from "./useProducts";

type CatalogItem = components["schemas"]["CatalogItem"];

const DEBOUNCE_MS = 300;
const SEARCH_LIMIT = 20;
// 検索語の上限(サーバの catalog.Query と同じ 60 文字)。超える入力は欄で止める
const MAX_QUERY_LENGTH = 60;
const GENERIC_ERROR = "エラーが発生しました";
// Yahoo!デベロッパーネットワークのクレジット表示ガイドラインが定める HTML(固定の文字列。利用者の入力は含まない)。
const YAHOO_CREDIT_HTML = `<!-- Begin Yahoo! JAPAN Web Services Attribution Snippet -->
<span style="margin:15px 15px 15px 15px"><a href="https://developer.yahoo.co.jp/sitemap/">Webサービス by Yahoo! JAPAN</a></span>
<!-- End Yahoo! JAPAN Web Services Attribution Snippet -->`;

// アーカイブ済みの商品を戻したときは新しい商品を作らないので、入力された初期在庫は記録されない。
function restored(initialStock: string, onDone: () => void): void {
  if ((parseMinimumStock(initialStock) ?? 0) > 0) {
    showNotice("在庫に戻しました。初期在庫は記録していないので、補充から入れてください");
  }
  onDone();
}

type Step =
  | { kind: "search" }
  | { kind: "lookup"; jan: string }
  | { kind: "adopt"; item: CatalogItem }
  | { kind: "custom"; name: string; jan: string | null };

// 単位・最低在庫・初期在庫・画像の注記は採用 / 独自追加で共通。
function ProductForm(props: {
  title: string;
  submitLabel: string;
  submitDisabled: boolean;
  unit: string;
  onUnitChange: (unit: string) => void;
  minimumStock: string;
  onMinimumStockChange: (value: string) => void;
  initialStock: string;
  onInitialStockChange: (value: string) => void;
  onSubmit: () => void;
  onBack: () => void;
  children: React.ReactNode;
}) {
  // 初期在庫も最低在庫と同じく 0〜999,999 の整数
  const valid =
    isValidUnit(props.unit) &&
    parseMinimumStock(props.minimumStock) !== null &&
    parseMinimumStock(props.initialStock) !== null;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (valid && !props.submitDisabled) {
      props.onSubmit();
    }
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Button variant="ghost" size="sm" onClick={props.onBack} className="-ml-4 self-start">
        検索に戻る
      </Button>
      <h2 className="m-0 text-lg font-bold">{props.title}</h2>
      {props.children}
      <UnitField value={props.unit} onChange={props.onUnitChange} />
      <TextField
        label="最低在庫"
        type="number"
        value={props.minimumStock}
        onChange={(event) => props.onMinimumStockChange(event.target.value)}
        hint="これ以下で買い物リストへ"
        min={0}
        inputMode="numeric"
      />
      <TextField
        label="初期在庫"
        type="number"
        value={props.initialStock}
        onChange={(event) => props.onInitialStockChange(event.target.value)}
        hint="今ある数。0 なら記録しません"
        min={0}
        inputMode="numeric"
      />
      <p className="m-0 text-[13px] text-ink-sub">
        画像は追加後、商品マスタの編集から設定できます。
      </p>
      <Button type="submit" disabled={!valid || props.submitDisabled}>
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
  const conflict = useJanConflict(householdId);
  const [name, setName] = useState(item.name);
  const [unit, setUnit] = useState("個");
  const [minimumStock, setMinimumStock] = useState("1");
  const [initialStock, setInitialStock] = useState("0");
  const submit = async () => {
    const stock = parseMinimumStock(minimumStock);
    const initial = parseMinimumStock(initialStock);
    if (stock === null || initial === null) {
      return;
    }
    const trimmed = name.trim();
    try {
      await adopt.mutateAsync({
        catalogItemId: item.id,
        name: trimmed,
        unit: unit.trim(),
        minimumStock: stock,
        ...(initial > 0 ? { initialQuantity: initial } : {}),
      });
      showNotice(`「${trimmed}」を追加しました`);
      onDone();
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        await conflict.handle(item.jan);
        return;
      }
      showNotice(GENERIC_ERROR);
    }
  };
  return (
    <ProductForm
      title="世帯に採用する"
      submitLabel="この世帯に採用する"
      submitDisabled={!isValidName(name) || adopt.isPending}
      unit={unit}
      onUnitChange={setUnit}
      minimumStock={minimumStock}
      onMinimumStockChange={setMinimumStock}
      initialStock={initialStock}
      onInitialStockChange={setInitialStock}
      onSubmit={() => void submit()}
      onBack={onBack}
    >
      <TextField
        label="商品名"
        value={name}
        onChange={(event) => setName(event.target.value)}
        hint="商品名は自由に変更できます。"
      />
      <ArchivedJanDialog
        product={conflict.archived}
        householdId={householdId}
        onClose={conflict.close}
        onRestored={() => restored(initialStock, onDone)}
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
  const conflict = useJanConflict(householdId);
  const [name, setName] = useState(initialName);
  const [unit, setUnit] = useState("個");
  const [minimumStock, setMinimumStock] = useState("1");
  const [initialStock, setInitialStock] = useState("0");
  const nameOk = isValidName(name);
  const submit = async () => {
    const stock = parseMinimumStock(minimumStock);
    const initial = parseMinimumStock(initialStock);
    if (stock === null || initial === null) {
      return;
    }
    const trimmed = name.trim();
    try {
      await add.mutateAsync({
        name: trimmed,
        unit: unit.trim(),
        minimumStock: stock,
        ...(jan === null ? {} : { jan }),
        ...(initial > 0 ? { initialQuantity: initial } : {}),
      });
      showNotice(`「${trimmed}」を追加しました`);
      onDone();
    } catch (error) {
      if (error instanceof ApiError && error.status === 409 && jan !== null) {
        await conflict.handle(jan);
        return;
      }
      showNotice(GENERIC_ERROR);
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
      initialStock={initialStock}
      onInitialStockChange={setInitialStock}
      onSubmit={() => void submit()}
      onBack={onBack}
    >
      <TextField
        label="商品名"
        value={name}
        onChange={(event) => setName(event.target.value)}
        hint="商品名は自由に変更できます。"
      />
      {jan !== null && (
        <div>
          <p className="m-0 text-[13px] text-ink-sub">JANコード</p>
          <p className="m-0 font-mono">{jan}</p>
        </div>
      )}
      <ArchivedJanDialog
        product={conflict.archived}
        householdId={householdId}
        onClose={conflict.close}
        onRestored={() => restored(initialStock, onDone)}
      />
    </ProductForm>
  );
}

function SearchStep({
  input,
  onInputChange,
  onSelect,
  onCustom,
  onLookup,
  onScan,
}: {
  input: string;
  onInputChange: (input: string) => void;
  onSelect: (item: CatalogItem) => void;
  onCustom: (name: string) => void;
  onLookup: (jan: string) => void;
  onScan: () => void;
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
      <div className="flex gap-2">
        <div className="flex-1">
          <SearchField
            value={input}
            onChange={onInputChange}
            maxLength={MAX_QUERY_LENGTH}
            placeholder="商品名 または JANコードで検索"
            label="商品を検索"
            autoFocus
          />
        </div>
        <IconButton tone="surface" label="バーコードを読み取る" onClick={onScan}>
          <ScanBarcode aria-hidden="true" className="size-[22px]" />
        </IconButton>
      </div>
      <p className="m-0 text-[13px] text-ink-sub">
        商品マスタから選ぶか、見つからない商品はその場で在庫に追加できます。単位や最低在庫はあとから変えられます。
      </p>
      <ListGroup>
        {jan !== null && (
          <ListRow title={`JANコード「${jan}」で商品を探す`} onClick={() => onLookup(jan)} />
        )}
        {searching &&
          (results.data ?? []).map((item) => (
            <ListRow
              key={item.id}
              title={item.name}
              subtitle={item.jan}
              onClick={() => onSelect(item)}
            />
          ))}
        {searching && (
          <ListRow title={`「${debounced}」を世帯に追加`} onClick={() => onCustom(debounced)} />
        )}
      </ListGroup>
    </div>
  );
}

type Props = {
  householdId: string;
  onBack: () => void;
  onDone: () => void;
  // 開いた時点で照会する JAN(?jan= から渡る。検証済み)
  initialJan?: string;
};

export function AddProductPage({ householdId, onBack, onDone, initialJan }: Props) {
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

  const [scanning, setScanning] = useState(false);
  const initialLookedUp = useRef(false);
  useEffect(() => {
    // StrictMode の二重実行で二度照会しない
    if (initialJan === undefined || initialLookedUp.current) {
      return;
    }
    initialLookedUp.current = true;
    setInput(initialJan);
    void lookup(initialJan);
    // 開いた時点の 1 回だけ実行する
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onDetected = (jan: string) => {
    setScanning(false);
    setInput(jan);
    void lookup(jan);
  };

  const backToSearch = () => setStep({ kind: "search" });

  return (
    <main>
      <PageHeader title="商品を追加" onBack={onBack} />
      <div className="mx-auto flex max-w-xl flex-col gap-4 px-5 pb-8 pt-4">
        {step.kind === "search" && (
          <SearchStep
            input={input}
            onInputChange={setInput}
            onSelect={(item) => setStep({ kind: "adopt", item })}
            onCustom={(name) => setStep({ kind: "custom", name, jan: null })}
            onLookup={(jan) => void lookup(jan)}
            onScan={() => setScanning(true)}
          />
        )}
        {step.kind === "lookup" && (
          <div className="flex items-center gap-3">
            <Spinner />
            <p className="m-0">JANコードから商品情報を取得中…</p>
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
        <ScanDialog open={scanning} onClose={() => setScanning(false)} onDetected={onDetected} />
        {/* JAN の照会に Yahoo!ショッピング 商品検索 API を使うため、規定のクレジットを画面の下部に出す。
            HTML は https://developer.yahoo.co.jp/attribution/ の(A)を改変せずに使う。
            Tailwind の preflight がリンクの色・下線を消すので、ブラウザ既定の表示に戻す(revert)。 */}
        <div
          className="mt-8 text-center [&_a]:[color:revert] [&_a]:[text-decoration:revert]"
          dangerouslySetInnerHTML={{ __html: YAHOO_CREDIT_HTML }}
        />
      </div>
    </main>
  );
}
