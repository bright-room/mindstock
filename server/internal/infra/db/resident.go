package db

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/resident"
)

type residentRow struct {
	ID          uuid.UUID `gorm:"type:uuid;primaryKey"`
	AuthSubject string    `gorm:"not null;uniqueIndex"`
	DisplayName string    `gorm:"not null"`
	CreatedAt   time.Time
	UpdatedAt   time.Time
}

func (residentRow) TableName() string { return "residents" }

func toRow(r resident.Resident) residentRow {
	return residentRow{
		ID:          uuid.UUID(r.ID),
		AuthSubject: r.Subject.String(),
		DisplayName: r.DisplayName.String(),
	}
}

func (row residentRow) toDomain() (resident.Resident, error) {
	subject, err := resident.NewAuthSubject(row.AuthSubject)
	if err != nil {
		return resident.Resident{}, fmt.Errorf("corrupt resident %s: %w", row.ID, err)
	}
	name, err := resident.NewDisplayName(row.DisplayName)
	if err != nil {
		return resident.Resident{}, fmt.Errorf("corrupt resident %s: %w", row.ID, err)
	}
	return resident.Resident{ID: resident.ID(row.ID), Subject: subject, DisplayName: name}, nil
}

type ResidentRepository struct{ DB *gorm.DB }

func NewResidentRepository(db *gorm.DB) *ResidentRepository {
	return &ResidentRepository{DB: db}
}

func (r *ResidentRepository) FindBySubject(ctx context.Context, s resident.AuthSubject) (resident.Resident, error) {
	return r.findOne(ctx, "auth_subject = ?", s.String())
}

func (r *ResidentRepository) FindByID(ctx context.Context, id resident.ID) (resident.Resident, error) {
	return r.findOne(ctx, "id = ?", uuid.UUID(id))
}

func (r *ResidentRepository) ListByIDs(ctx context.Context, ids []resident.ID) ([]resident.Resident, error) {
	seen := map[resident.ID]struct{}{}
	uniq := make([]uuid.UUID, 0, len(ids))
	for _, id := range ids {
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		uniq = append(uniq, uuid.UUID(id))
	}
	if len(uniq) == 0 {
		return []resident.Resident{}, nil
	}
	var rows []residentRow
	if err := conn(ctx, r.DB).Where("id IN ?", uniq).Order("id").Find(&rows).Error; err != nil {
		return nil, fmt.Errorf("list residents: %w", err)
	}
	if len(rows) != len(uniq) {
		return nil, fmt.Errorf("%w: resident", domain.ErrNotFound)
	}
	out := make([]resident.Resident, 0, len(rows))
	for _, row := range rows {
		res, err := row.toDomain()
		if err != nil {
			return nil, err
		}
		out = append(out, res)
	}
	return out, nil
}

func (r *ResidentRepository) findOne(ctx context.Context, query string, arg any) (resident.Resident, error) {
	var row residentRow
	if err := conn(ctx, r.DB).Where(query, arg).Take(&row).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return resident.Resident{}, fmt.Errorf("%w: resident", domain.ErrNotFound)
		}
		return resident.Resident{}, fmt.Errorf("find resident: %w", err)
	}
	return row.toDomain()
}

func (r *ResidentRepository) Create(ctx context.Context, res resident.Resident) error {
	row := toRow(res)
	if err := conn(ctx, r.DB).Create(&row).Error; err != nil {
		if errors.Is(err, gorm.ErrDuplicatedKey) {
			return fmt.Errorf("%w: resident already registered", domain.ErrConflict)
		}
		return fmt.Errorf("create resident: %w", err)
	}
	return nil
}

func (r *ResidentRepository) Save(ctx context.Context, res resident.Resident) error {
	row := toRow(res)
	result := conn(ctx, r.DB).Model(&residentRow{}).Where("id = ?", row.ID).Update("display_name", row.DisplayName)
	if result.Error != nil {
		return fmt.Errorf("save resident: %w", result.Error)
	}
	if result.RowsAffected == 0 {
		return fmt.Errorf("%w: resident", domain.ErrNotFound)
	}
	return nil
}
