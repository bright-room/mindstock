import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { useActiveHousehold } from "../household/activeHousehold";
import { canEditStock, canManageMaster } from "../household/roles";

type Props = {
  onOpenSettings: () => void;
  onAddProduct: () => void;
  onOpenProductMaster: () => void;
};

export function HomePlaceholder({ onOpenSettings, onAddProduct, onOpenProductMaster }: Props) {
  const { active } = useActiveHousehold();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 p-4">
      <Typography variant="h4" component="h1">
        {active?.name}
      </Typography>
      {active !== null && canEditStock(active.myRole) && (
        <Button variant="contained" onClick={onAddProduct}>
          商品を追加
        </Button>
      )}
      {active !== null && canManageMaster(active.myRole) && (
        <Button variant="outlined" onClick={onOpenProductMaster}>
          商品マスタ
        </Button>
      )}
      <Button variant="outlined" onClick={onOpenSettings}>
        設定
      </Button>
    </main>
  );
}
