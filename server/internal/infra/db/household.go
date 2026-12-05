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
	"github.com/bright-room/mindstock/server/internal/domain/resident"
)

type householdRow struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey"`
	Name      string    `gorm:"type:varchar(30);not null"`
	CreatedAt time.Time
	UpdatedAt time.Time
}

func (householdRow) TableName() string { return "households" }

type householdMemberRow struct {
	HouseholdID uuid.UUID `gorm:"type:uuid;primaryKey"`
	ResidentID  uuid.UUID `gorm:"type:uuid;primaryKey;index"`
	Role        string    `gorm:"type:varchar(16);not null"`
	CreatedAt   time.Time
}

func (householdMemberRow) TableName() string { return "household_members" }

// memberJoinRow は household_members と residents を JOIN した読み出し用の行。
type memberJoinRow struct {
	HouseholdID uuid.UUID
	ResidentID  uuid.UUID
	Role        string
	AuthSubject string
	DisplayName string
}

func (mr memberJoinRow) toDomain() (household.Member, error) {
	role, err := household.ParseRole(mr.Role)
	if err != nil {
		return household.Member{}, fmt.Errorf("corrupt member %s: %w", mr.ResidentID, err)
	}
	res, err := residentRow{ID: mr.ResidentID, AuthSubject: mr.AuthSubject, DisplayName: mr.DisplayName}.toDomain()
	if err != nil {
		return household.Member{}, err
	}
	return household.Member{Resident: res, Role: role}, nil
}

type HouseholdRepository struct{ DB *gorm.DB }

func NewHouseholdRepository(db *gorm.DB) *HouseholdRepository {
	return &HouseholdRepository{DB: db}
}

func (r *HouseholdRepository) FindByID(ctx context.Context, id household.ID) (household.Household, error) {
	return r.find(ctx, id, "")
}

func (r *HouseholdRepository) FindByIDForUpdate(ctx context.Context, id household.ID) (household.Household, error) {
	return r.find(ctx, id, "UPDATE")
}

func (r *HouseholdRepository) FindByIDForShare(ctx context.Context, id household.ID) (household.Household, error) {
	return r.find(ctx, id, "SHARE")
}

// find は lock が空でなければ世帯行をその強さ(UPDATE / SHARE)でロックして読む。
func (r *HouseholdRepository) find(ctx context.Context, id household.ID, lock string) (household.Household, error) {
	q := conn(ctx, r.DB)
	if lock != "" {
		q = q.Clauses(clause.Locking{Strength: lock})
	}
	var row householdRow
	if err := q.Where("id = ?", uuid.UUID(id)).Take(&row).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return household.Household{}, fmt.Errorf("%w: household", domain.ErrNotFound)
		}
		return household.Household{}, fmt.Errorf("find household: %w", err)
	}
	hs, err := r.assemble(ctx, []householdRow{row})
	if err != nil {
		return household.Household{}, err
	}
	return hs[0], nil
}

func (r *HouseholdRepository) ListByMember(ctx context.Context, rid resident.ID) ([]household.Household, error) {
	var rows []householdRow
	err := conn(ctx, r.DB).
		Joins("JOIN household_members m ON m.household_id = households.id").
		Where("m.resident_id = ?", uuid.UUID(rid)).
		Order("households.created_at, households.id").
		Find(&rows).Error
	if err != nil {
		return nil, fmt.Errorf("list households: %w", err)
	}
	return r.assemble(ctx, rows)
}

// assemble は世帯行のメンバーを一括で引いて(N+1 にせず)集約へ復元する。
// メンバーの並びはオーナー → 参加順(Household.Owner() が先頭を返すため)。
func (r *HouseholdRepository) assemble(ctx context.Context, rows []householdRow) ([]household.Household, error) {
	out := make([]household.Household, 0, len(rows))
	if len(rows) == 0 {
		return out, nil
	}
	ids := make([]uuid.UUID, len(rows))
	for i, row := range rows {
		ids[i] = row.ID
	}
	var mrows []memberJoinRow
	err := conn(ctx, r.DB).Table("household_members AS m").
		Select("m.household_id, m.resident_id, m.role, r.auth_subject, r.display_name").
		Joins("JOIN residents r ON r.id = m.resident_id").
		Where("m.household_id IN ?", ids).
		Clauses(clause.OrderBy{Expression: clause.Expr{
			SQL:                "(m.role = ?) DESC, m.created_at, m.resident_id",
			Vars:               []any{household.RoleOwner.String()},
			WithoutParentheses: true,
		}}).
		Scan(&mrows).Error
	if err != nil {
		return nil, fmt.Errorf("load household members: %w", err)
	}
	byHousehold := make(map[uuid.UUID][]household.Member, len(rows))
	for _, mr := range mrows {
		m, err := mr.toDomain()
		if err != nil {
			return nil, err
		}
		byHousehold[mr.HouseholdID] = append(byHousehold[mr.HouseholdID], m)
	}
	for _, row := range rows {
		name, err := household.NewName(row.Name)
		if err != nil {
			return nil, fmt.Errorf("corrupt household %s: %w", row.ID, err)
		}
		members := byHousehold[row.ID]
		if len(members) == 0 {
			return nil, fmt.Errorf("corrupt household %s: no members", row.ID)
		}
		out = append(out, household.Household{ID: household.ID(row.ID), Name: name, Members: members})
	}
	return out, nil
}

func (r *HouseholdRepository) Create(ctx context.Context, h household.Household) error {
	tx := conn(ctx, r.DB)
	row := householdRow{ID: uuid.UUID(h.ID), Name: h.Name.String()}
	if err := tx.Create(&row).Error; err != nil {
		if errors.Is(err, gorm.ErrDuplicatedKey) {
			return fmt.Errorf("%w: household already exists", domain.ErrConflict)
		}
		return fmt.Errorf("create household: %w", err)
	}
	return r.upsertMembers(tx, h)
}

func (r *HouseholdRepository) Save(ctx context.Context, h household.Household) error {
	tx := conn(ctx, r.DB)
	res := tx.Model(&householdRow{}).Where("id = ?", uuid.UUID(h.ID)).Update("name", h.Name.String())
	if res.Error != nil {
		return fmt.Errorf("save household: %w", res.Error)
	}
	if res.RowsAffected == 0 {
		return fmt.Errorf("%w: household", domain.ErrNotFound)
	}
	keep := make([]uuid.UUID, len(h.Members))
	for i, m := range h.Members {
		keep[i] = uuid.UUID(m.Resident.ID)
	}
	if err := tx.Where("household_id = ? AND resident_id NOT IN ?", uuid.UUID(h.ID), keep).
		Delete(&householdMemberRow{}).Error; err != nil {
		return fmt.Errorf("remove household members: %w", err)
	}
	return r.upsertMembers(tx, h)
}

func (r *HouseholdRepository) upsertMembers(tx *gorm.DB, h household.Household) error {
	// 一括 INSERT の created_at が同値にならないよう、メンバーの並び順に 1µs ずつずらす。
	// 既存メンバーは ON CONFLICT で role だけ更新するので created_at(参加順)は保たれる。
	base := time.Now()
	rows := make([]householdMemberRow, len(h.Members))
	for i, m := range h.Members {
		rows[i] = householdMemberRow{
			HouseholdID: uuid.UUID(h.ID),
			ResidentID:  uuid.UUID(m.Resident.ID),
			Role:        m.Role.String(),
			CreatedAt:   base.Add(time.Duration(i) * time.Microsecond),
		}
	}
	err := tx.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "household_id"}, {Name: "resident_id"}},
		DoUpdates: clause.AssignmentColumns([]string{"role"}),
	}).Create(&rows).Error
	if err != nil {
		return fmt.Errorf("save household members: %w", err)
	}
	return nil
}
