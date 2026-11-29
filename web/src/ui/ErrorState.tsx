import { Button } from "./Button";

export function ErrorState({
  message,
  onRetry,
  retrying = false,
}: {
  message: string;
  onRetry: () => void;
  retrying?: boolean;
}) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <p className="m-0 text-base text-ink">{message}</p>
      <Button variant="secondary" loading={retrying} onClick={onRetry}>
        再試行
      </Button>
    </div>
  );
}
