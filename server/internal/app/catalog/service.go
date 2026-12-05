// Package catalog は商品カタログ(初期候補)のユースケース。
package catalog

import (
	"context"
	"errors"
	"fmt"
	"log/slog"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/barcode"
	dcatalog "github.com/bright-room/mindstock/server/internal/domain/catalog"
)

// Service はカタログの検索・照会。カタログは世帯に属さないので認可は要らない。
type Service struct {
	repo   Repository
	source ProductSource
}

func NewService(repo Repository, source ProductSource) *Service {
	return &Service{repo: repo, source: source}
}

func (s *Service) Search(ctx context.Context, q dcatalog.Query, limit dcatalog.SearchLimit) ([]dcatalog.Item, error) {
	return s.repo.Search(ctx, q, limit)
}

// LookupByJAN はカタログ商品を返す。カタログに無ければ外部の情報源を引き、見つかればカタログに保存して返す。
// どちらにも無ければ domain.ErrNotFound。外部の失敗も、商品追加を止めないよう domain.ErrNotFound にする。
func (s *Service) LookupByJAN(ctx context.Context, j barcode.JAN) (dcatalog.Item, error) {
	item, err := s.repo.FindByJAN(ctx, j)
	if !errors.Is(err, domain.ErrNotFound) {
		return item, err
	}
	name, err := s.source.LookupByJAN(ctx, j)
	if err != nil {
		if !errors.Is(err, domain.ErrNotFound) {
			slog.WarnContext(ctx, "external product lookup failed", "error", err)
		}
		return dcatalog.Item{}, fmt.Errorf("%w: catalog item", domain.ErrNotFound)
	}
	item = dcatalog.Item{ID: dcatalog.NewItemID(), JAN: j, Name: name}
	if err := s.repo.Create(ctx, item); err != nil {
		if errors.Is(err, domain.ErrConflict) {
			// 同じ JAN の照会が同時に走り、先に保存された。保存済みのものを返す。
			return s.repo.FindByJAN(ctx, j)
		}
		return dcatalog.Item{}, err
	}
	return item, nil
}
