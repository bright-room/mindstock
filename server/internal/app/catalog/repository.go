package catalog

import (
	"context"

	"github.com/bright-room/mindstock/server/internal/domain/barcode"
	dcatalog "github.com/bright-room/mindstock/server/internal/domain/catalog"
)

type Repository interface {
	// Search は名前に q を含む(大文字小文字を区別しない、% と _ は文字どおり)商品を name, id の昇順で最大 limit 件返す。0 件なら空スライス。
	Search(ctx context.Context, q dcatalog.Query, limit dcatalog.SearchLimit) ([]dcatalog.Item, error)
	// FindByJAN は無ければ domain.ErrNotFound をラップしたエラーを返す。
	FindByJAN(ctx context.Context, j barcode.JAN) (dcatalog.Item, error)
	// FindByID は無ければ domain.ErrNotFound をラップしたエラーを返す。
	FindByID(ctx context.Context, id dcatalog.ItemID) (dcatalog.Item, error)
	// Create はカタログ商品を保存する。同じ JAN が既にあれば domain.ErrConflict をラップしたエラーを返す。
	Create(ctx context.Context, item dcatalog.Item) error
}

// ProductSource は JAN から商品名を引く外部の情報源。見つからなければ domain.ErrNotFound をラップしたエラーを返す。
type ProductSource interface {
	LookupByJAN(ctx context.Context, j barcode.JAN) (dcatalog.ItemName, error)
}
