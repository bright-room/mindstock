package resident

import (
	"context"

	dresident "github.com/bright-room/mindstock/server/internal/domain/resident"
)

type Repository interface {
	// FindBySubject は未登録なら domain.ErrNotFound をラップしたエラーを返す。
	FindBySubject(ctx context.Context, s dresident.AuthSubject) (dresident.Resident, error)
	// FindByID は未登録なら domain.ErrNotFound をラップしたエラーを返す。
	FindByID(ctx context.Context, id dresident.ID) (dresident.Resident, error)
	// ListByIDs は重複 ID を 1 件にまとめて返す。1 件でも未登録なら domain.ErrNotFound をラップしたエラーを返す。空なら空。
	ListByIDs(ctx context.Context, ids []dresident.ID) ([]dresident.Resident, error)
	// Create は subject が重複していれば domain.ErrConflict をラップしたエラーを返す。
	Create(ctx context.Context, r dresident.Resident) error
	// Save は表示名を更新する。対象がなければ domain.ErrNotFound をラップしたエラーを返す。
	Save(ctx context.Context, r dresident.Resident) error
}
