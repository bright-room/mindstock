package events

import (
	"encoding/json"
	"fmt"

	"github.com/google/uuid"

	"github.com/bright-room/mindstock/server/internal/app"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dproduct "github.com/bright-room/mindstock/server/internal/domain/product"
	dresident "github.com/bright-room/mindstock/server/internal/domain/resident"
)

// メッセージ上のイベントの種類。SSE のイベント名と揃える。
const (
	typeStockChanged      = "stock.changed"
	typeProductChanged    = "product.changed"
	typeHouseholdChanged  = "household.changed"
	typeMembershipRevoked = "membership.revoked"
)

// wireEvent はメッセージ基盤で運ぶイベントの JSON 形。
type wireEvent struct {
	Type      string     `json:"type"`
	Household uuid.UUID  `json:"household"`
	Product   *uuid.UUID `json:"product,omitempty"`
	Resident  *uuid.UUID `json:"resident,omitempty"`
}

// encode はイベントを JSON にする。
func encode(e app.Event) ([]byte, error) {
	w := wireEvent{Household: uuid.UUID(e.HouseholdID())}
	switch e := e.(type) {
	case app.StockChanged:
		p := uuid.UUID(e.Product)
		w.Type, w.Product = typeStockChanged, &p
	case app.ProductChanged:
		p := uuid.UUID(e.Product)
		w.Type, w.Product = typeProductChanged, &p
	case app.HouseholdChanged:
		w.Type = typeHouseholdChanged
	case app.MembershipRevoked:
		r := uuid.UUID(e.Resident)
		w.Type, w.Resident = typeMembershipRevoked, &r
	default:
		return nil, fmt.Errorf("unknown event %T", e)
	}
	return json.Marshal(w)
}

// decode は JSON をイベントに戻す。
func decode(b []byte) (app.Event, error) {
	var w wireEvent
	if err := json.Unmarshal(b, &w); err != nil {
		return nil, fmt.Errorf("decode event: %w", err)
	}
	h := dhousehold.ID(w.Household)
	switch w.Type {
	case typeStockChanged:
		if w.Product == nil {
			return nil, fmt.Errorf("decode event: %s without product", w.Type)
		}
		return app.StockChanged{Household: h, Product: dproduct.ID(*w.Product)}, nil
	case typeProductChanged:
		if w.Product == nil {
			return nil, fmt.Errorf("decode event: %s without product", w.Type)
		}
		return app.ProductChanged{Household: h, Product: dproduct.ID(*w.Product)}, nil
	case typeHouseholdChanged:
		return app.HouseholdChanged{Household: h}, nil
	case typeMembershipRevoked:
		if w.Resident == nil {
			return nil, fmt.Errorf("decode event: %s without resident", w.Type)
		}
		return app.MembershipRevoked{Household: h, Resident: dresident.ID(*w.Resident)}, nil
	}
	return nil, fmt.Errorf("decode event: unknown type %q", w.Type)
}
