package httpapi

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"

	appstock "github.com/bright-room/mindstock/server/internal/app/stock"
	"github.com/bright-room/mindstock/server/internal/domain"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dproduct "github.com/bright-room/mindstock/server/internal/domain/product"
	dstock "github.com/bright-room/mindstock/server/internal/domain/stock"
	"github.com/bright-room/mindstock/server/internal/http/api"
)

func (h *Handler) ListStocks(ctx context.Context, req api.ListStocksRequestObject) (api.ListStocksResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	vs, err := h.stock.List(ctx, me.ID, dhousehold.ID(req.HouseholdId))
	if err != nil {
		return nil, err
	}
	// nil スライスは JSON で null になるので、必ず長さ 0 の非 nil で作る。
	out := make([]api.Stock, 0, len(vs))
	for _, v := range vs {
		out = append(out, toAPIStock(v))
	}
	return api.ListStocks200JSONResponse{Stocks: out}, nil
}

func (h *Handler) ListMovements(ctx context.Context, req api.ListMovementsRequestObject) (api.ListMovementsResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	rows, err := h.stock.History(ctx, me.ID, dproduct.ID(req.ProductId))
	if err != nil {
		return nil, err
	}
	out := make([]api.Movement, 0, len(rows))
	for _, r := range rows {
		out = append(out, toAPIMovement(r))
	}
	return api.ListMovements200JSONResponse{Movements: out}, nil
}

func (h *Handler) ListActivity(ctx context.Context, req api.ListActivityRequestObject) (api.ListActivityResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	rows, err := h.stock.Activity(ctx, me.ID, dhousehold.ID(req.HouseholdId))
	if err != nil {
		return nil, err
	}
	out := make([]api.ActivityEntry, 0, len(rows))
	for _, r := range rows {
		out = append(out, toAPIActivity(r))
	}
	return api.ListActivity200JSONResponse{Entries: out}, nil
}

func (h *Handler) SetWanted(ctx context.Context, req api.SetWantedRequestObject) (api.SetWantedResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	// wanted が欠落しているとポインタが nil になる(false との区別のため)。
	if req.Body == nil || req.Body.Wanted == nil {
		return nil, fmt.Errorf("%w: wanted is required", domain.ErrValidation)
	}
	if err := h.stock.SetWanted(ctx, me.ID, dproduct.ID(req.ProductId), dstock.WantedOf(*req.Body.Wanted)); err != nil {
		return nil, err
	}
	return api.SetWanted204Response{}, nil
}

func (h *Handler) Replenish(ctx context.Context, req api.ReplenishRequestObject) (api.ReplenishResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	q, at, note, err := moveInput(req.Body)
	if err != nil {
		return nil, err
	}
	if err := h.stock.Replenish(ctx, me.ID, dproduct.ID(req.ProductId), q, at, note); err != nil {
		return nil, err
	}
	return api.Replenish204Response{}, nil
}

func (h *Handler) Consume(ctx context.Context, req api.ConsumeRequestObject) (api.ConsumeResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	q, at, note, err := moveInput(req.Body)
	if err != nil {
		return nil, err
	}
	if err := h.stock.Consume(ctx, me.ID, dproduct.ID(req.ProductId), q, at, note); err != nil {
		return nil, err
	}
	return api.Consume204Response{}, nil
}

func (h *Handler) Correct(ctx context.Context, req api.CorrectRequestObject) (api.CorrectResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	if req.Body == nil {
		return nil, fmt.Errorf("%w: request body is required", domain.ErrValidation)
	}
	target, err := dstock.NewMovementID(req.MovementId)
	if err != nil {
		return nil, err
	}
	q, err := dstock.NewQuantity(req.Body.Quantity)
	if err != nil {
		return nil, err
	}
	reason, err := dstock.NewReason(req.Body.Reason)
	if err != nil {
		return nil, err
	}
	if err := h.stock.Correct(ctx, me.ID, target, q, reason); err != nil {
		return nil, err
	}
	return api.Correct204Response{}, nil
}

func (h *Handler) ArchiveProduct(ctx context.Context, req api.ArchiveProductRequestObject) (api.ArchiveProductResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.stock.Archive(ctx, me.ID, dproduct.ID(req.ProductId)); err != nil {
		return nil, err
	}
	return api.ArchiveProduct204Response{}, nil
}

func (h *Handler) UnarchiveProduct(ctx context.Context, req api.UnarchiveProductRequestObject) (api.UnarchiveProductResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.stock.Unarchive(ctx, me.ID, dproduct.ID(req.ProductId)); err != nil {
		return nil, err
	}
	return api.UnarchiveProduct204Response{}, nil
}

// moveInput は補充・消費の入力を値オブジェクトに直す。
// occurredAt が無いと生成型ではゼロ時刻になるので、ここで弾く。note 省略は空文字。
func moveInput(body *api.MoveRequest) (dstock.Quantity, time.Time, dstock.Note, error) {
	if body == nil {
		return dstock.Quantity{}, time.Time{}, dstock.Note{}, fmt.Errorf("%w: request body is required", domain.ErrValidation)
	}
	if body.OccurredAt.IsZero() {
		return dstock.Quantity{}, time.Time{}, dstock.Note{}, fmt.Errorf("%w: occurredAt is required", domain.ErrValidation)
	}
	q, err := dstock.NewQuantity(body.Quantity)
	if err != nil {
		return dstock.Quantity{}, time.Time{}, dstock.Note{}, err
	}
	raw := ""
	if body.Note != nil {
		raw = *body.Note
	}
	note, err := dstock.NewNote(raw)
	if err != nil {
		return dstock.Quantity{}, time.Time{}, dstock.Note{}, err
	}
	return q, body.OccurredAt, note, nil
}

// toAPIStock は在庫の 1 行を API 型に変換する。forecastDays は予測できるときだけ載せる。
func toAPIStock(v appstock.StockView) api.Stock {
	out := api.Stock{
		Product:  toAPIProduct(v.Product),
		Quantity: v.Quantity.Int32(),
		Status:   api.StockStatus(v.Status.String()),
		Wanted:   v.Wanted.IsWanted(),
		Need:     api.ShoppingNeed(v.Need.String()),
		Shortage: v.Shortage.Int32(),
	}
	if d, ok := v.Forecast(); ok {
		n := d.Int32()
		out.ForecastDays = &n
	}
	return out
}

// toAPIMovement は履歴の 1 行を API 型に変換する。訂正はされているときだけ載せる。
func toAPIMovement(r appstock.HistoryRow) api.Movement {
	out := api.Movement{
		Id:                r.ID.Int64(),
		Kind:              api.MovementKind(r.Kind.String()),
		Quantity:          r.Quantity.Int32(),
		EffectiveQuantity: r.Effective.Int32(),
		OccurredAt:        r.OccurredAt,
		Note:              r.Note.String(),
	}
	out.Actor.ResidentId = uuid.UUID(r.Actor.ID)
	out.Actor.DisplayName = r.Actor.DisplayName.String()
	if q, reason, ok := r.Corrected(); ok {
		out.Correction = &struct {
			Quantity int32  `json:"quantity"`
			Reason   string `json:"reason"`
		}{Quantity: q.Int32(), Reason: reason.String()}
	}
	return out
}

// toAPIActivity は活動の 1 行を API 型に変換する。変動の写像は toAPIMovement に任せる。
func toAPIActivity(r appstock.ActivityRow) api.ActivityEntry {
	m := toAPIMovement(r.HistoryRow)
	out := api.ActivityEntry{
		Actor:             m.Actor,
		Correction:        m.Correction,
		EffectiveQuantity: m.EffectiveQuantity,
		Id:                m.Id,
		Kind:              m.Kind,
		Note:              m.Note,
		OccurredAt:        m.OccurredAt,
		Quantity:          m.Quantity,
	}
	out.Product.Id = uuid.UUID(r.Product.ID)
	out.Product.Name = r.Product.Name.String()
	out.Product.Unit = r.Product.Unit.String()
	return out
}
