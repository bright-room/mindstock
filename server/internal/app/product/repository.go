package product

import (
	"context"
	"io"

	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dproduct "github.com/bright-room/mindstock/server/internal/domain/product"
)

type ImageStorage interface {
	// Store は原画像を加工して保存し、保存キーを返す。デコードできない・大きすぎる画像は domain.ErrValidation。
	Store(ctx context.Context, raw io.Reader) (dproduct.ImageKey, error)
	// URL は有効期限 1 時間の presigned GET URL を返す(通信しない)。
	URL(ctx context.Context, key dproduct.ImageKey) (dproduct.ImageURL, error)
}

type Repository interface {
	// FindByID は無ければ domain.ErrNotFound をラップしたエラーを返す。
	FindByID(ctx context.Context, id dproduct.ID) (dproduct.Product, error)
	// FindByIDForUpdate は商品行をロックして読む。トランザクション内で呼ぶ。無ければ domain.ErrNotFound。
	FindByIDForUpdate(ctx context.Context, id dproduct.ID) (dproduct.Product, error)
	// ListByHousehold は世帯の指定した状態の商品を作成順(id 昇順)に返す。0 件なら空スライス。
	ListByHousehold(ctx context.Context, hid dhousehold.ID, status dproduct.Status) ([]dproduct.Product, error)
	// Create は同じ世帯に同じ JAN の商品があれば domain.ErrConflict をラップしたエラーを返す(トランザクションは壊さない)。
	Create(ctx context.Context, p dproduct.Product) error
	// Save は単位・最低在庫・画像キー・状態を更新する。対象がなければ domain.ErrNotFound。
	Save(ctx context.Context, p dproduct.Product) error
}
