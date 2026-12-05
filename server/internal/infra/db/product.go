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
	"github.com/bright-room/mindstock/server/internal/domain/barcode"
	"github.com/bright-room/mindstock/server/internal/domain/catalog"
	"github.com/bright-room/mindstock/server/internal/domain/household"
	"github.com/bright-room/mindstock/server/internal/domain/product"
)

// productRow の JAN は世帯内で一意(JAN 無しは何件でも可)。部分ユニークインデックスは
// (household_id, jan) の 2 列に同じ名前を付けて作る。
type productRow struct {
	ID            uuid.UUID  `gorm:"type:uuid;primaryKey"`
	HouseholdID   uuid.UUID  `gorm:"type:uuid;not null;index;uniqueIndex:products_household_jan,where:jan IS NOT NULL"`
	Name          string     `gorm:"type:varchar(150);not null"`
	JAN           *string    `gorm:"column:jan;type:varchar(13);uniqueIndex:products_household_jan,where:jan IS NOT NULL"`
	CatalogItemID *uuid.UUID `gorm:"type:uuid"`
	Unit          string     `gorm:"type:varchar(10);not null"`
	MinimumStock  int32      `gorm:"not null"`
	Status        string     `gorm:"type:varchar(16);not null;default:active"`
	ImageKey      *string    `gorm:"type:varchar(64)"`
	Wanted        bool       `gorm:"not null;default:false"`
	CreatedAt     time.Time
	UpdatedAt     time.Time
}

func (productRow) TableName() string { return "products" }

func newProductRow(p product.Product) productRow {
	row := productRow{
		ID:           uuid.UUID(p.ID),
		HouseholdID:  uuid.UUID(p.HouseholdID),
		Name:         p.Name.String(),
		Unit:         p.Unit.String(),
		MinimumStock: p.MinimumStock.Int32(),
		ImageKey:     imageKeyColumn(p.Image),
		Status:       p.Status.String(),
	}
	if j, ok := p.Barcode.JAN(); ok {
		s := j.String()
		row.JAN = &s
	}
	if id, ok := p.Origin.CatalogItemID(); ok {
		u := uuid.UUID(id)
		row.CatalogItemID = &u
	}
	return row
}

func imageKeyColumn(img product.Image) *string {
	if k, ok := img.Key(); ok {
		s := k.String()
		return &s
	}
	return nil
}

func (row productRow) toDomain() (product.Product, error) {
	corrupt := func(err error) (product.Product, error) {
		return product.Product{}, fmt.Errorf("corrupt product %s: %w", row.ID, err)
	}
	name, err := product.NewName(row.Name)
	if err != nil {
		return corrupt(err)
	}
	unit, err := product.NewUnit(row.Unit)
	if err != nil {
		return corrupt(err)
	}
	minimum, err := product.RestoreMinimumStock(row.MinimumStock)
	if err != nil {
		return corrupt(err)
	}
	bc := barcode.Unlinked()
	if row.JAN != nil {
		jan, err := barcode.NewJAN(*row.JAN)
		if err != nil {
			return corrupt(err)
		}
		bc = barcode.LinkedTo(jan)
	}
	origin := product.Custom()
	if row.CatalogItemID != nil {
		origin = product.FromCatalog(catalog.ItemID(*row.CatalogItemID))
	}
	image := product.NoImage()
	if row.ImageKey != nil {
		k, err := product.NewImageKey(*row.ImageKey)
		if err != nil {
			return corrupt(err)
		}
		image = product.StoredAt(k)
	}
	status, err := product.ParseStatus(row.Status)
	if err != nil {
		return corrupt(err)
	}
	return product.Product{
		ID:           product.ID(row.ID),
		HouseholdID:  household.ID(row.HouseholdID),
		Name:         name,
		Barcode:      bc,
		Origin:       origin,
		Unit:         unit,
		MinimumStock: minimum,
		Image:        image,
		Status:       status,
	}, nil
}

type ProductRepository struct{ DB *gorm.DB }

func NewProductRepository(db *gorm.DB) *ProductRepository {
	return &ProductRepository{DB: db}
}

func (r *ProductRepository) FindByID(ctx context.Context, id product.ID) (product.Product, error) {
	return r.find(ctx, id, false)
}

func (r *ProductRepository) FindByIDForUpdate(ctx context.Context, id product.ID) (product.Product, error) {
	return r.find(ctx, id, true)
}

func (r *ProductRepository) find(ctx context.Context, id product.ID, lock bool) (product.Product, error) {
	q := conn(ctx, r.DB)
	if lock {
		q = q.Clauses(clause.Locking{Strength: "UPDATE"})
	}
	var row productRow
	if err := q.Where("id = ?", uuid.UUID(id)).Take(&row).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return product.Product{}, fmt.Errorf("%w: product", domain.ErrNotFound)
		}
		return product.Product{}, fmt.Errorf("find product: %w", err)
	}
	return row.toDomain()
}

func (r *ProductRepository) ListByHousehold(ctx context.Context, hid household.ID, status product.Status) ([]product.Product, error) {
	var rows []productRow
	err := conn(ctx, r.DB).Where("household_id = ? AND status = ?", uuid.UUID(hid), status.String()).Order("id").Find(&rows).Error
	if err != nil {
		return nil, fmt.Errorf("list products: %w", err)
	}
	out := make([]product.Product, 0, len(rows))
	for _, row := range rows {
		p, err := row.toDomain()
		if err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, nil
}

// Create は ON CONFLICT DO NOTHING で世帯内の JAN 重複(部分ユニークインデックス)を判定する。
// 一意制約違反を起こすと PostgreSQL がトランザクションを中断させるため。
func (r *ProductRepository) Create(ctx context.Context, p product.Product) error {
	row := newProductRow(p)
	res := conn(ctx, r.DB).Clauses(clause.OnConflict{DoNothing: true}).Create(&row)
	if res.Error != nil {
		return fmt.Errorf("create product: %w", res.Error)
	}
	if res.RowsAffected == 0 {
		return fmt.Errorf("%w: product already exists", domain.ErrConflict)
	}
	return nil
}

// Save は世帯内の JAN 重複(部分ユニークインデックス違反)を domain.ErrConflict にする。
func (r *ProductRepository) Save(ctx context.Context, p product.Product) error {
	row := newProductRow(p)
	res := conn(ctx, r.DB).Model(&productRow{}).Where("id = ?", uuid.UUID(p.ID)).Updates(map[string]any{
		"name":          p.Name.String(),
		"jan":           row.JAN,
		"unit":          p.Unit.String(),
		"minimum_stock": p.MinimumStock.Int32(),
		"image_key":     imageKeyColumn(p.Image),
		"status":        p.Status.String(),
	})
	if res.Error != nil {
		if errors.Is(res.Error, gorm.ErrDuplicatedKey) {
			return fmt.Errorf("%w: product jan already exists", domain.ErrConflict)
		}
		return fmt.Errorf("save product: %w", res.Error)
	}
	if res.RowsAffected == 0 {
		return fmt.Errorf("%w: product", domain.ErrNotFound)
	}
	return nil
}
