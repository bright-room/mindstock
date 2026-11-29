package httpapi

import (
	"context"

	"github.com/google/uuid"

	"github.com/bright-room/mindstock/server/internal/domain/barcode"
	dcatalog "github.com/bright-room/mindstock/server/internal/domain/catalog"
	"github.com/bright-room/mindstock/server/internal/http/api"
)

func (h *Handler) SearchCatalog(ctx context.Context, req api.SearchCatalogRequestObject) (api.SearchCatalogResponseObject, error) {
	if _, err := RequireRegistered(ctx); err != nil {
		return nil, err
	}
	q, err := dcatalog.NewQuery(req.Params.Q)
	if err != nil {
		return nil, err
	}
	limit := dcatalog.DefaultSearchLimit()
	if req.Params.Limit != nil {
		limit, err = dcatalog.NewSearchLimit(int(*req.Params.Limit))
		if err != nil {
			return nil, err
		}
	}
	items, err := h.catalog.Search(ctx, q, limit)
	if err != nil {
		return nil, err
	}
	// nil スライスは JSON で null になるので、必ず長さ 0 の非 nil で作る。
	out := make([]api.CatalogItem, 0, len(items))
	for _, it := range items {
		out = append(out, toAPICatalogItem(it))
	}
	return api.SearchCatalog200JSONResponse{Items: out}, nil
}

func (h *Handler) LookupCatalogByJan(ctx context.Context, req api.LookupCatalogByJanRequestObject) (api.LookupCatalogByJanResponseObject, error) {
	if _, err := RequireRegistered(ctx); err != nil {
		return nil, err
	}
	jan, err := barcode.NewJAN(req.Jan)
	if err != nil {
		return nil, err
	}
	it, err := h.catalog.LookupByJAN(ctx, jan)
	if err != nil {
		return nil, err
	}
	return api.LookupCatalogByJan200JSONResponse(toAPICatalogItem(it)), nil
}

func toAPICatalogItem(it dcatalog.Item) api.CatalogItem {
	return api.CatalogItem{Id: uuid.UUID(it.ID), Jan: it.JAN.String(), Name: it.Name.String()}
}
