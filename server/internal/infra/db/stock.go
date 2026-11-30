package db

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/product"
	"github.com/bright-room/mindstock/server/internal/domain/resident"
	"github.com/bright-room/mindstock/server/internal/domain/stock"
)

// movementRow は追記のみの在庫変動。target / reason は訂正のときだけ値を持つ。
type movementRow struct {
	ID               int64     `gorm:"primaryKey;autoIncrement;index:movements_product_id,priority:2"`
	ProductID        uuid.UUID `gorm:"type:uuid;not null;index:movements_product_id,priority:1"`
	Kind             string    `gorm:"type:varchar(16);not null"`
	Quantity         int32     `gorm:"not null"`
	OccurredAt       time.Time `gorm:"not null"`
	ActorResidentID  uuid.UUID `gorm:"type:uuid;not null"`
	Note             string    `gorm:"type:varchar(255);not null;default:''"`
	TargetMovementID *int64
	Reason           *string `gorm:"type:varchar(255)"`
	CreatedAt        time.Time
}

func (movementRow) TableName() string { return "stock_movements" }

func newMovementRow(pid product.ID, m stock.Movement) movementRow {
	row := movementRow{
		ProductID:       uuid.UUID(pid),
		Kind:            m.Kind().String(),
		Quantity:        m.Quantity().Int32(),
		OccurredAt:      m.OccurredAt(),
		ActorResidentID: uuid.UUID(m.Actor()),
		Note:            m.Note().String(),
	}
	if target, reason, ok := m.Correction(); ok {
		t := target.Int64()
		r := reason.String()
		row.TargetMovementID = &t
		row.Reason = &r
	}
	return row
}

func (row movementRow) toDomain() (stock.Movement, error) {
	corrupt := func(err error) (stock.Movement, error) {
		return stock.Movement{}, fmt.Errorf("corrupt movement %d: %w", row.ID, err)
	}
	id, err := stock.NewMovementID(row.ID)
	if err != nil {
		return corrupt(err)
	}
	kind, err := stock.ParseKind(row.Kind)
	if err != nil {
		return corrupt(err)
	}
	q, err := stock.RestoreQuantity(row.Quantity)
	if err != nil {
		return corrupt(err)
	}
	note, err := stock.NewNote(row.Note)
	if err != nil {
		return corrupt(err)
	}
	var target stock.MovementID
	if row.TargetMovementID != nil {
		if target, err = stock.NewMovementID(*row.TargetMovementID); err != nil {
			return corrupt(err)
		}
	}
	var reason stock.Reason
	if row.Reason != nil {
		if reason, err = stock.NewReason(*row.Reason); err != nil {
			return corrupt(err)
		}
	}
	return stock.RestoreMovement(id, kind, q, row.OccurredAt, resident.ID(row.ActorResidentID), note, target, reason)
}

func movementsOf(rows []movementRow) (stock.Movements, error) {
	list := make([]stock.Movement, 0, len(rows))
	for _, row := range rows {
		m, err := row.toDomain()
		if err != nil {
			return stock.Movements{}, err
		}
		list = append(list, m)
	}
	return stock.MovementsOf(list), nil
}

type MovementRepository struct{ DB *gorm.DB }

func NewMovementRepository(db *gorm.DB) *MovementRepository {
	return &MovementRepository{DB: db}
}

func (r *MovementRepository) ListByProduct(ctx context.Context, pid product.ID) (stock.Movements, error) {
	var rows []movementRow
	if err := conn(ctx, r.DB).Where("product_id = ?", uuid.UUID(pid)).Order("id").Find(&rows).Error; err != nil {
		return stock.Movements{}, fmt.Errorf("list movements: %w", err)
	}
	return movementsOf(rows)
}

func (r *MovementRepository) ListByProducts(ctx context.Context, pids []product.ID) (map[product.ID]stock.Movements, error) {
	out := map[product.ID]stock.Movements{}
	if len(pids) == 0 {
		return out, nil
	}
	ids := make([]uuid.UUID, len(pids))
	for i, pid := range pids {
		ids[i] = uuid.UUID(pid)
	}
	var rows []movementRow
	if err := conn(ctx, r.DB).Where("product_id IN ?", ids).Order("id").Find(&rows).Error; err != nil {
		return nil, fmt.Errorf("list movements: %w", err)
	}
	byProduct := map[product.ID][]movementRow{}
	for _, row := range rows {
		pid := product.ID(row.ProductID)
		byProduct[pid] = append(byProduct[pid], row)
	}
	for pid, rs := range byProduct {
		ms, err := movementsOf(rs)
		if err != nil {
			return nil, err
		}
		out[pid] = ms
	}
	return out, nil
}

func (r *MovementRepository) ProductOf(ctx context.Context, mid stock.MovementID) (product.ID, error) {
	var row movementRow
	if err := conn(ctx, r.DB).Select("product_id").Where("id = ?", mid.Int64()).Take(&row).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return product.ID{}, fmt.Errorf("%w: movement", domain.ErrNotFound)
		}
		return product.ID{}, fmt.Errorf("find movement: %w", err)
	}
	return product.ID(row.ProductID), nil
}

func (r *MovementRepository) Append(ctx context.Context, pid product.ID, m stock.Movement) (stock.MovementID, error) {
	row := newMovementRow(pid, m)
	if err := conn(ctx, r.DB).Create(&row).Error; err != nil {
		return stock.MovementID{}, fmt.Errorf("append movement: %w", err)
	}
	return stock.NewMovementID(row.ID)
}
