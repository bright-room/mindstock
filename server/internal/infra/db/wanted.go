package db

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"gorm.io/gorm"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/household"
	"github.com/bright-room/mindstock/server/internal/domain/product"
	"github.com/bright-room/mindstock/server/internal/domain/stock"
)

// WantedRepository は products.wanted 列だけを読み書きする。
type WantedRepository struct{ DB *gorm.DB }

func NewWantedRepository(db *gorm.DB) *WantedRepository {
	return &WantedRepository{DB: db}
}

// ListWanted は希望が立っている商品だけをキーに持つ。
func (r *WantedRepository) ListWanted(ctx context.Context, hid household.ID) (map[product.ID]stock.Wanted, error) {
	var ids []uuid.UUID
	err := conn(ctx, r.DB).Model(&productRow{}).
		Where("household_id = ? AND wanted", uuid.UUID(hid)).
		Pluck("id", &ids).Error
	if err != nil {
		return nil, fmt.Errorf("list wanted: %w", err)
	}
	out := make(map[product.ID]stock.Wanted, len(ids))
	for _, id := range ids {
		out[product.ID(id)] = stock.WantedOf(true)
	}
	return out, nil
}

// Set は wanted 列だけを更新する。同値更新でも PostgreSQL は行数 1 を返す。
func (r *WantedRepository) Set(ctx context.Context, pid product.ID, w stock.Wanted) error {
	res := conn(ctx, r.DB).Model(&productRow{}).Where("id = ?", uuid.UUID(pid)).Update("wanted", w.IsWanted())
	if res.Error != nil {
		return fmt.Errorf("set wanted: %w", res.Error)
	}
	if res.RowsAffected == 0 {
		return fmt.Errorf("%w: product", domain.ErrNotFound)
	}
	return nil
}
