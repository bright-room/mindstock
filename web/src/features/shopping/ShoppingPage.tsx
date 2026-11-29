import Typography from "@mui/material/Typography";

type Props = {
  householdId: string;
  onOpenProduct: (productId: string) => void;
};

// Task 6 で中身を作る。
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function ShoppingPage(_props: Props) {
  return (
    <main className="p-4">
      <Typography variant="h5" component="h1">
        買い物リスト
      </Typography>
    </main>
  );
}
