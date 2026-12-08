package httpapi

import (
	"context"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"

	"github.com/google/uuid"

	appproduct "github.com/bright-room/mindstock/server/internal/app/product"
	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/barcode"
	dcatalog "github.com/bright-room/mindstock/server/internal/domain/catalog"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dproduct "github.com/bright-room/mindstock/server/internal/domain/product"
	dstock "github.com/bright-room/mindstock/server/internal/domain/stock"
	"github.com/bright-room/mindstock/server/internal/http/api"
)

// imageField は画像アップロードの multipart で画像を載せるフィールド名。
const imageField = "image"

func (h *Handler) ListProducts(ctx context.Context, req api.ListProductsRequestObject) (api.ListProductsResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	// status 省略時は採用中。生成コードは enum を検証しないのでここで弾く。
	status := dproduct.StatusActive
	if req.Params.Status != nil {
		status, err = dproduct.ParseStatus(string(*req.Params.Status))
		if err != nil {
			return nil, err
		}
	}
	vs, err := h.products.List(ctx, me.ID, dhousehold.ID(req.HouseholdId), status)
	if err != nil {
		return nil, err
	}
	// nil スライスは JSON で null になるので、必ず長さ 0 の非 nil で作る。
	out := make([]api.Product, 0, len(vs))
	for _, v := range vs {
		out = append(out, toAPIProduct(v))
	}
	return api.ListProducts200JSONResponse{Products: out}, nil
}

func (h *Handler) AdoptProduct(ctx context.Context, req api.AdoptProductRequestObject) (api.AdoptProductResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	if req.Body == nil {
		return nil, fmt.Errorf("%w: request body is required", domain.ErrValidation)
	}
	name, err := dproduct.NewName(req.Body.Name)
	if err != nil {
		return nil, err
	}
	unit, minimum, err := productSettings(req.Body.Unit, req.Body.MinimumStock)
	if err != nil {
		return nil, err
	}
	initial, err := initialQuantityOf(req.Body.InitialQuantity)
	if err != nil {
		return nil, err
	}
	v, err := h.products.Adopt(ctx, me.ID, dhousehold.ID(req.HouseholdId), dcatalog.ItemID(req.Body.CatalogItemId), name, unit, minimum, initial)
	if err != nil {
		return nil, err
	}
	return api.AdoptProduct201JSONResponse(toAPIProduct(v)), nil
}

// initialQuantityOf は本文の initialQuantity を初期在庫にする。省かれていれば初期在庫なし。
func initialQuantityOf(raw *int32) (dstock.InitialQuantity, error) {
	if raw == nil {
		return dstock.NoInitialQuantity(), nil
	}
	return dstock.NewInitialQuantity(*raw)
}

// barcodeOf は本文の jan を Barcode にする。省かれていれば JAN なし。
func barcodeOf(raw *string) (barcode.Barcode, error) {
	if raw == nil {
		return barcode.Unlinked(), nil
	}
	jan, err := barcode.NewJAN(*raw)
	if err != nil {
		return barcode.Barcode{}, err
	}
	return barcode.LinkedTo(jan), nil
}

func (h *Handler) AddCustomProduct(ctx context.Context, req api.AddCustomProductRequestObject) (api.AddCustomProductResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	if req.Body == nil {
		return nil, fmt.Errorf("%w: request body is required", domain.ErrValidation)
	}
	name, err := dproduct.NewName(req.Body.Name)
	if err != nil {
		return nil, err
	}
	bc, err := barcodeOf(req.Body.Jan)
	if err != nil {
		return nil, err
	}
	unit, minimum, err := productSettings(req.Body.Unit, req.Body.MinimumStock)
	if err != nil {
		return nil, err
	}
	initial, err := initialQuantityOf(req.Body.InitialQuantity)
	if err != nil {
		return nil, err
	}
	v, err := h.products.AddCustom(ctx, me.ID, dhousehold.ID(req.HouseholdId), name, bc, unit, minimum, initial)
	if err != nil {
		return nil, err
	}
	return api.AddCustomProduct201JSONResponse(toAPIProduct(v)), nil
}

func (h *Handler) ChangeProductSettings(ctx context.Context, req api.ChangeProductSettingsRequestObject) (api.ChangeProductSettingsResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	if req.Body == nil {
		return nil, fmt.Errorf("%w: request body is required", domain.ErrValidation)
	}
	name, err := dproduct.NewName(req.Body.Name)
	if err != nil {
		return nil, err
	}
	bc, err := barcodeOf(req.Body.Jan)
	if err != nil {
		return nil, err
	}
	unit, minimum, err := productSettings(req.Body.Unit, req.Body.MinimumStock)
	if err != nil {
		return nil, err
	}
	v, err := h.products.ChangeSettings(ctx, me.ID, dproduct.ID(req.ProductId), name, bc, unit, minimum)
	if err != nil {
		return nil, err
	}
	return api.ChangeProductSettings200JSONResponse(toAPIProduct(v)), nil
}

func (h *Handler) UploadProductImage(ctx context.Context, req api.UploadProductImageRequestObject) (api.UploadProductImageResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	raw, err := imagePart(req.Body)
	if err != nil {
		return nil, err
	}
	v, err := h.products.UploadImage(ctx, me.ID, dproduct.ID(req.ProductId), raw)
	if err != nil {
		return nil, err
	}
	return api.UploadProductImage200JSONResponse(toAPIProduct(v)), nil
}

func (h *Handler) RemoveProductImage(ctx context.Context, req api.RemoveProductImageRequestObject) (api.RemoveProductImageResponseObject, error) {
	me, err := RequireRegistered(ctx)
	if err != nil {
		return nil, err
	}
	v, err := h.products.RemoveImage(ctx, me.ID, dproduct.ID(req.ProductId))
	if err != nil {
		return nil, err
	}
	return api.RemoveProductImage200JSONResponse(toAPIProduct(v)), nil
}

func productSettings(rawUnit string, rawMin int32) (dproduct.Unit, dproduct.MinimumStock, error) {
	unit, err := dproduct.NewUnit(rawUnit)
	if err != nil {
		return dproduct.Unit{}, dproduct.MinimumStock{}, err
	}
	minimum, err := dproduct.NewMinimumStock(rawMin)
	if err != nil {
		return dproduct.Unit{}, dproduct.MinimumStock{}, err
	}
	return unit, minimum, nil
}

// imagePart は multipart 本文から画像のパートを探して返す。無ければ domain.ErrValidation。
func imagePart(r *multipart.Reader) (io.Reader, error) {
	if r == nil {
		return nil, fmt.Errorf("%w: multipart body is required", domain.ErrValidation)
	}
	for {
		part, err := r.NextPart()
		if errors.Is(err, io.EOF) {
			return nil, fmt.Errorf("%w: %q part is required", domain.ErrValidation, imageField)
		}
		if err != nil {
			return nil, fmt.Errorf("%w: invalid multipart body: %v", domain.ErrValidation, err)
		}
		if part.FormName() == imageField {
			return bodyLimitReader{r: part}, nil
		}
	}
}

// bodyLimitReader は本文の上限超過(http.MaxBytesReader)を domain.ErrValidation に変える。
// そのままだとストレージ側で読み取り失敗として 500 になってしまうため。
type bodyLimitReader struct {
	r io.Reader
}

func (b bodyLimitReader) Read(p []byte) (int, error) {
	n, err := b.r.Read(p)
	var tooLarge *http.MaxBytesError
	if errors.As(err, &tooLarge) {
		return n, fmt.Errorf("%w: request body exceeds %d bytes", domain.ErrValidation, tooLarge.Limit)
	}
	return n, err
}

// toAPIProduct は商品を API 型に変換する。JAN と画像 URL は値があるときだけ載せる。
func toAPIProduct(v appproduct.View) api.Product {
	p := v.Product
	out := api.Product{
		Id:           uuid.UUID(p.ID),
		HouseholdId:  uuid.UUID(p.HouseholdID),
		Name:         p.Name.String(),
		Unit:         p.Unit.String(),
		MinimumStock: p.MinimumStock.Int32(),
		Status:       api.ProductStatus(p.Status.String()),
	}
	if jan, ok := p.Barcode.JAN(); ok {
		s := jan.String()
		out.Jan = &s
	}
	if url, ok := v.ImageURL(); ok {
		s := url.String()
		out.ImageUrl = &s
	}
	return out
}
