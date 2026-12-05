package catalog

import (
	"context"
	"fmt"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/barcode"
	dcatalog "github.com/bright-room/mindstock/server/internal/domain/catalog"
)

// NoProductSource は外部の情報源を使わないときの ProductSource。常に見つからない。
type NoProductSource struct{}

func (NoProductSource) LookupByJAN(_ context.Context, j barcode.JAN) (dcatalog.ItemName, error) {
	return dcatalog.ItemName{}, fmt.Errorf("%w: external product %s", domain.ErrNotFound, j)
}
