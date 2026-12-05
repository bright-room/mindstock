package db

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/barcode"
	"github.com/bright-room/mindstock/server/internal/domain/catalog"
)

type catalogItemRow struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey"`
	JAN       string    `gorm:"column:jan;type:varchar(13);not null;uniqueIndex"`
	Name      string    `gorm:"type:varchar(150);not null"`
	CreatedAt time.Time
}

func (catalogItemRow) TableName() string { return "catalog_items" }

func (row catalogItemRow) toDomain() (catalog.Item, error) {
	jan, err := barcode.NewJAN(row.JAN)
	if err != nil {
		return catalog.Item{}, fmt.Errorf("corrupt catalog item %s: %w", row.ID, err)
	}
	name, err := catalog.NewItemName(row.Name)
	if err != nil {
		return catalog.Item{}, fmt.Errorf("corrupt catalog item %s: %w", row.ID, err)
	}
	return catalog.Item{ID: catalog.ItemID(row.ID), JAN: jan, Name: name}, nil
}

type CatalogRepository struct{ DB *gorm.DB }

func NewCatalogRepository(db *gorm.DB) *CatalogRepository {
	return &CatalogRepository{DB: db}
}

// likeEscaper は LIKE のメタ文字を ESCAPE '\' 付きで文字どおりに扱うためのもの。
var likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

func (r *CatalogRepository) Search(ctx context.Context, q catalog.Query, limit catalog.SearchLimit) ([]catalog.Item, error) {
	var rows []catalogItemRow
	err := conn(ctx, r.DB).
		Where(`name ILIKE ? ESCAPE '\'`, "%"+likeEscaper.Replace(q.String())+"%").
		Order("name, id").
		Limit(limit.Int()).
		Find(&rows).Error
	if err != nil {
		return nil, fmt.Errorf("search catalog: %w", err)
	}
	out := make([]catalog.Item, 0, len(rows))
	for _, row := range rows {
		item, err := row.toDomain()
		if err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, nil
}

func (r *CatalogRepository) Create(ctx context.Context, item catalog.Item) error {
	row := catalogItemRow{ID: uuid.UUID(item.ID), JAN: item.JAN.String(), Name: item.Name.String()}
	res := conn(ctx, r.DB).Clauses(clause.OnConflict{DoNothing: true}).Create(&row)
	if res.Error != nil {
		return fmt.Errorf("create catalog item: %w", res.Error)
	}
	if res.RowsAffected == 0 {
		return fmt.Errorf("%w: catalog item already exists", domain.ErrConflict)
	}
	return nil
}

func (r *CatalogRepository) FindByJAN(ctx context.Context, j barcode.JAN) (catalog.Item, error) {
	return r.findBy(ctx, "jan = ?", j.String())
}

func (r *CatalogRepository) FindByID(ctx context.Context, id catalog.ItemID) (catalog.Item, error) {
	return r.findBy(ctx, "id = ?", uuid.UUID(id))
}

func (r *CatalogRepository) findBy(ctx context.Context, cond string, arg any) (catalog.Item, error) {
	var row catalogItemRow
	if err := conn(ctx, r.DB).Where(cond, arg).Take(&row).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return catalog.Item{}, fmt.Errorf("%w: catalog item", domain.ErrNotFound)
		}
		return catalog.Item{}, fmt.Errorf("find catalog item: %w", err)
	}
	return row.toDomain()
}
