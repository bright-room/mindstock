// Package stock は在庫のユースケース。
package stock

import (
	"context"

	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dproduct "github.com/bright-room/mindstock/server/internal/domain/product"
	dstock "github.com/bright-room/mindstock/server/internal/domain/stock"
)

// WantedRepository は商品ごとの手動希望の永続化。
type WantedRepository interface {
	// ListWanted は世帯の商品のうち希望が立っているものだけをキーに持つ(状態は問わない)。
	ListWanted(ctx context.Context, hid dhousehold.ID) (map[dproduct.ID]dstock.Wanted, error)
	// Set は希望の列だけを更新する。商品が無ければ domain.ErrNotFound をラップしたエラーを返す。
	Set(ctx context.Context, pid dproduct.ID, w dstock.Wanted) error
}

// MovementRepository は追記のみの在庫変動の永続化。
type MovementRepository interface {
	// ListByProduct は商品の変動を ID 昇順で返す。0 件なら空。
	ListByProduct(ctx context.Context, pid dproduct.ID) (dstock.Movements, error)
	// ListByProducts は商品ごとの変動を ID 昇順で返す(1 クエリ)。変動の無い商品はキーが無い。
	ListByProducts(ctx context.Context, pids []dproduct.ID) (map[dproduct.ID]dstock.Movements, error)
	// ProductOf は変動の商品 ID を返す。無ければ domain.ErrNotFound をラップしたエラーを返す。
	ProductOf(ctx context.Context, mid dstock.MovementID) (dproduct.ID, error)
	// Append は変動を追記し、採番された ID を返す。
	Append(ctx context.Context, pid dproduct.ID, m dstock.Movement) (dstock.MovementID, error)
}
