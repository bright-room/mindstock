// Package catalog は商品カタログ(初期候補)のユースケース。
package catalog

import (
	"context"

	"github.com/bright-room/mindstock/server/internal/domain/barcode"
	dcatalog "github.com/bright-room/mindstock/server/internal/domain/catalog"
)

// Service はカタログの検索・照会。カタログは世帯に属さないので認可は要らない。
type Service struct {
	repo Repository
}

func NewService(repo Repository) *Service {
	return &Service{repo: repo}
}

func (s *Service) Search(ctx context.Context, q dcatalog.Query, limit dcatalog.SearchLimit) ([]dcatalog.Item, error) {
	return s.repo.Search(ctx, q, limit)
}

// LookupByJAN は登録済みのカタログ商品を返す。無ければ domain.ErrNotFound。
func (s *Service) LookupByJAN(ctx context.Context, j barcode.JAN) (dcatalog.Item, error) {
	return s.repo.FindByJAN(ctx, j)
}
