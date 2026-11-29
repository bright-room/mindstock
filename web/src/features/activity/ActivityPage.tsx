import Typography from "@mui/material/Typography";

type Props = {
  householdId: string;
  onOpenProduct: (productId: string) => void;
};

// Task 7 で中身を作る。
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function ActivityPage(_props: Props) {
  return (
    <main className="p-4">
      <Typography variant="h5" component="h1">
        履歴
      </Typography>
    </main>
  );
}
