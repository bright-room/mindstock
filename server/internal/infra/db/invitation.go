package db

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/household"
)

type invitationRow struct {
	Code        string    `gorm:"type:varchar(6);primaryKey"`
	HouseholdID uuid.UUID `gorm:"type:uuid;not null;index"`
	Role        string    `gorm:"type:varchar(16);not null"`
	RevokedAt   *time.Time
	CreatedAt   time.Time
}

func (invitationRow) TableName() string { return "invitations" }

func (row invitationRow) toDomain() (household.Invitation, error) {
	code, err := household.NewCode(row.Code)
	if err != nil {
		return household.Invitation{}, fmt.Errorf("corrupt invitation %s: %w", row.Code, err)
	}
	role, err := household.ParseGrantableRole(row.Role)
	if err != nil {
		return household.Invitation{}, fmt.Errorf("corrupt invitation %s: %w", row.Code, err)
	}
	return household.Invitation{
		Code:        code,
		HouseholdID: household.ID(row.HouseholdID),
		Role:        role,
		Revoked:     row.RevokedAt != nil,
	}, nil
}

type InvitationRepository struct{ DB *gorm.DB }

func NewInvitationRepository(db *gorm.DB) *InvitationRepository {
	return &InvitationRepository{DB: db}
}

// Create は ON CONFLICT DO NOTHING で重複を判定する。一意制約違反を起こすと
// PostgreSQL がトランザクションを中断させるため。
func (r *InvitationRepository) Create(ctx context.Context, inv household.Invitation) error {
	row := invitationRow{Code: inv.Code.String(), HouseholdID: uuid.UUID(inv.HouseholdID), Role: inv.Role.String()}
	res := conn(ctx, r.DB).Clauses(clause.OnConflict{DoNothing: true}).Create(&row)
	if res.Error != nil {
		return fmt.Errorf("create invitation: %w", res.Error)
	}
	if res.RowsAffected == 0 {
		return fmt.Errorf("%w: invitation code already exists", domain.ErrConflict)
	}
	return nil
}

func (r *InvitationRepository) FindByCode(ctx context.Context, c household.Code) (household.Invitation, error) {
	var row invitationRow
	if err := conn(ctx, r.DB).Where("code = ?", c.String()).Take(&row).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return household.Invitation{}, fmt.Errorf("%w: invitation", domain.ErrNotFound)
		}
		return household.Invitation{}, fmt.Errorf("find invitation: %w", err)
	}
	return row.toDomain()
}

func (r *InvitationRepository) ListUsable(ctx context.Context, hid household.ID) ([]household.Invitation, error) {
	var rows []invitationRow
	err := conn(ctx, r.DB).
		Where("household_id = ? AND revoked_at IS NULL", uuid.UUID(hid)).
		Order("created_at, code").
		Find(&rows).Error
	if err != nil {
		return nil, fmt.Errorf("list invitations: %w", err)
	}
	out := make([]household.Invitation, 0, len(rows))
	for _, row := range rows {
		inv, err := row.toDomain()
		if err != nil {
			return nil, err
		}
		out = append(out, inv)
	}
	return out, nil
}

// Save は Revoked を反映する。失効済みの失効時刻は保つ。
func (r *InvitationRepository) Save(ctx context.Context, inv household.Invitation) error {
	res := conn(ctx, r.DB).Model(&invitationRow{}).Where("code = ?", inv.Code.String()).
		Update("revoked_at", gorm.Expr("CASE WHEN ? THEN COALESCE(revoked_at, now()) ELSE NULL END", inv.Revoked))
	if res.Error != nil {
		return fmt.Errorf("save invitation: %w", res.Error)
	}
	if res.RowsAffected == 0 {
		return fmt.Errorf("%w: invitation", domain.ErrNotFound)
	}
	return nil
}
