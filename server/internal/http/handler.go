// Package httpapi は REST API と SSE の HTTP ハンドラ・認証ミドルウェア・SPA 配信を提供する。
package httpapi

import (
	"context"
	"fmt"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	appcatalog "github.com/bright-room/mindstock/server/internal/app/catalog"
	apphousehold "github.com/bright-room/mindstock/server/internal/app/household"
	appproduct "github.com/bright-room/mindstock/server/internal/app/product"
	appresident "github.com/bright-room/mindstock/server/internal/app/resident"
	appstock "github.com/bright-room/mindstock/server/internal/app/stock"
	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/resident"
	"github.com/bright-room/mindstock/server/internal/http/api"
)

// Handler は api.StrictServerInterface の実装。エラーは返して WriteError に変換させる。
type Handler struct {
	residents  *appresident.Service
	households *apphousehold.Service
	catalog    *appcatalog.Service
	products   *appproduct.Service
	stock      *appstock.Service
}

var _ api.StrictServerInterface = (*Handler)(nil)

// NewHandler は strict handler でラップし、エラーを WriteError に流す ServerInterface を返す。
func NewHandler(residents *appresident.Service, households *apphousehold.Service, catalog *appcatalog.Service, products *appproduct.Service, stock *appstock.Service) api.ServerInterface {
	h := &Handler{residents: residents, households: households, catalog: catalog, products: products, stock: stock}
	return api.NewStrictHandlerWithOptions(h, nil, api.StrictGinServerOptions{
		RequestErrorHandlerFunc: func(c *gin.Context, err error) {
			WriteError(c, fmt.Errorf("%w: invalid request: %v", domain.ErrValidation, err))
		},
		HandlerErrorFunc:         WriteError,
		ResponseErrorHandlerFunc: WriteError,
	})
}

func (h *Handler) GetSession(ctx context.Context, _ api.GetSessionRequestObject) (api.GetSessionResponseObject, error) {
	s := SessionFrom(ctx)
	if !s.Registered {
		return api.GetSession200JSONResponse{Status: api.Unregistered}, nil
	}
	r := toAPI(s.Resident)
	return api.GetSession200JSONResponse{Status: api.Registered, Resident: &r}, nil
}

func (h *Handler) RegisterResident(ctx context.Context, req api.RegisterResidentRequestObject) (api.RegisterResidentResponseObject, error) {
	if req.Body == nil {
		return nil, fmt.Errorf("%w: request body is required", domain.ErrValidation)
	}
	name, err := resident.NewDisplayName(req.Body.DisplayName)
	if err != nil {
		return nil, err
	}
	r, err := h.residents.Register(ctx, SessionFrom(ctx).Subject, name)
	if err != nil {
		return nil, err
	}
	return api.RegisterResident201JSONResponse(toAPI(r)), nil
}

func (h *Handler) RenameMe(ctx context.Context, req api.RenameMeRequestObject) (api.RenameMeResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	if req.Body == nil {
		return nil, fmt.Errorf("%w: request body is required", domain.ErrValidation)
	}
	name, err := resident.NewDisplayName(req.Body.DisplayName)
	if err != nil {
		return nil, err
	}
	r, err := h.residents.Rename(ctx, me.ID, name)
	if err != nil {
		return nil, err
	}
	return api.RenameMe200JSONResponse(toAPI(r)), nil
}

func toAPI(r resident.Resident) api.Resident {
	return api.Resident{Id: uuid.UUID(r.ID), DisplayName: r.DisplayName.String()}
}
