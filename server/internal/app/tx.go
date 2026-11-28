package app

import "context"

// TxRunner は fn を 1 つのトランザクションで実行する。fn が error を返したらロールバックする。
type TxRunner interface {
	InTx(ctx context.Context, fn func(ctx context.Context) error) error
}
