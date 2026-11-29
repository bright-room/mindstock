package household

import (
	"context"

	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dresident "github.com/bright-room/mindstock/server/internal/domain/resident"
)

type Repository interface {
	// FindByID は無ければ domain.ErrNotFound をラップしたエラーを返す。
	FindByID(ctx context.Context, id dhousehold.ID) (dhousehold.Household, error)
	// FindByIDForUpdate は世帯行をロックして読む。トランザクション内で呼ぶ。無ければ domain.ErrNotFound。
	FindByIDForUpdate(ctx context.Context, id dhousehold.ID) (dhousehold.Household, error)
	// ListByMember は rid が所属する世帯を作成順に返す。0 件なら空スライス。
	ListByMember(ctx context.Context, rid dresident.ID) ([]dhousehold.Household, error)
	Create(ctx context.Context, h dhousehold.Household) error
	// Save は世帯名とメンバー集合(役割を含む)を h に一致させる。
	Save(ctx context.Context, h dhousehold.Household) error
}

type InvitationRepository interface {
	// Create はコードが重複していれば domain.ErrConflict をラップしたエラーを返す(トランザクションは壊さない)。
	Create(ctx context.Context, inv dhousehold.Invitation) error
	// FindByCode は無ければ domain.ErrNotFound をラップしたエラーを返す。
	FindByCode(ctx context.Context, c dhousehold.Code) (dhousehold.Invitation, error)
	// ListUsable は世帯の未失効の招待を発行順に返す。
	ListUsable(ctx context.Context, hid dhousehold.ID) ([]dhousehold.Invitation, error)
	// Save は失効状態を更新する。対象がなければ domain.ErrNotFound。
	Save(ctx context.Context, inv dhousehold.Invitation) error
}
