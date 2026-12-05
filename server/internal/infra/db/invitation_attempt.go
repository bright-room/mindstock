package db

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"

	"github.com/bright-room/mindstock/server/internal/domain/household"
	"github.com/bright-room/mindstock/server/internal/domain/resident"
)

// invitationFailureRow は存在しない招待コードでの照会・参加の失敗 1 件(総当たり対策)。
type invitationFailureRow struct {
	ID         uint64    `gorm:"primaryKey"`
	ResidentID uuid.UUID `gorm:"type:uuid;not null;index:invitation_failures_resident_failed_at,priority:1"`
	FailedAt   time.Time `gorm:"not null;index:invitation_failures_resident_failed_at,priority:2"`
}

func (invitationFailureRow) TableName() string { return "invitation_failures" }

type InvitationAttemptRepository struct{ DB *gorm.DB }

func NewInvitationAttemptRepository(db *gorm.DB) *InvitationAttemptRepository {
	return &InvitationAttemptRepository{DB: db}
}

func (r *InvitationAttemptRepository) CountFailuresSince(ctx context.Context, rid resident.ID, since time.Time) (household.FailedAttempts, error) {
	var n int64
	err := conn(ctx, r.DB).Model(&invitationFailureRow{}).
		Where("resident_id = ? AND failed_at > ?", uuid.UUID(rid), since).
		Count(&n).Error
	if err != nil {
		return household.FailedAttempts{}, fmt.Errorf("count invitation failures: %w", err)
	}
	return household.NewFailedAttempts(int(n))
}

// RecordFailure は失敗を追記し、数える期間を過ぎた同じ居住者の記録を消す(行が増え続けないように)。
func (r *InvitationAttemptRepository) RecordFailure(ctx context.Context, rid resident.ID, at time.Time) error {
	tx := conn(ctx, r.DB)
	if err := tx.Create(&invitationFailureRow{ResidentID: uuid.UUID(rid), FailedAt: at}).Error; err != nil {
		return fmt.Errorf("record invitation failure: %w", err)
	}
	err := tx.Where("resident_id = ? AND failed_at <= ?", uuid.UUID(rid), household.AttemptWindowStart(at)).
		Delete(&invitationFailureRow{}).Error
	if err != nil {
		return fmt.Errorf("prune invitation failures: %w", err)
	}
	return nil
}
