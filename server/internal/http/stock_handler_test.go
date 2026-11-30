package httpapi

import (
	"fmt"
	"strings"
	"testing"
	"time"

	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	"github.com/bright-room/mindstock/server/internal/http/api"
)

// stockEnv は owner / member(編集可)を持つ世帯と商品 1 件を揃えた環境。
type stockEnv struct {
	householdEnv
	hh api.Household
	p  api.Product
}

func newStockEnv(t *testing.T) stockEnv {
	t.Helper()
	env := newHouseholdEnv(t)
	hh := env.createHousehold(t, tokOwner)
	env.join(t, hh, "member", dhousehold.RoleMember)
	p := env.addProduct(t, hh, `{"name":"牛乳","unit":"本","minimumStock":2}`)
	return stockEnv{householdEnv: env, hh: hh, p: p}
}

func at(d time.Duration) string {
	return time.Now().Add(d).UTC().Format(time.RFC3339)
}

func (s stockEnv) move(t *testing.T, kind string, token string, qty int, occurredAt string) {
	t.Helper()
	body := fmt.Sprintf(`{"quantity":%d,"occurredAt":%q}`, qty, occurredAt)
	if w := do(s.e, "POST", "/api/products/"+s.p.Id.String()+"/"+kind, token, body); w.Code != 204 {
		t.Fatalf("%s: %d %s", kind, w.Code, w.Body.String())
	}
}

func (s stockEnv) movements(t *testing.T, token string) []api.Movement {
	t.Helper()
	w := do(s.e, "GET", "/api/products/"+s.p.Id.String()+"/movements", token, "")
	if w.Code != 200 {
		t.Fatalf("movements: %d %s", w.Code, w.Body.String())
	}
	var got api.MovementList
	decode(t, w, &got)
	return got.Movements
}

func TestListStocks(t *testing.T) {
	s := newStockEnv(t)
	path := "/api/households/" + s.hh.Id.String() + "/stocks"

	w := do(s.e, "GET", path, tokOwner, "")
	var empty api.StockList
	decode(t, w, &empty)
	if w.Code != 200 || len(empty.Stocks) != 1 || empty.Stocks[0].Quantity != 0 || empty.Stocks[0].Status != api.Out || empty.Stocks[0].Shortage != 2 {
		t.Fatalf("initial: %d %s", w.Code, w.Body.String())
	}

	s.move(t, "replenishments", tokOwner, 10, at(-72*time.Hour))
	s.move(t, "consumptions", tokOwner, 4, at(-24*time.Hour))
	other := s.addProduct(t, s.hh, `{"name":"卵","unit":"個","minimumStock":0}`)

	w = do(s.e, "GET", path, tokMember, "")
	if w.Code != 200 {
		t.Fatalf("status = %d %s", w.Code, w.Body.String())
	}
	var raw struct {
		Stocks []map[string]any `json:"stocks"`
	}
	decode(t, w, &raw)
	if len(raw.Stocks) != 2 {
		t.Fatalf("stocks = %s", w.Body.String())
	}
	first := raw.Stocks[0]
	if first["quantity"] != float64(6) || first["status"] != "ok" || first["forecastDays"] == nil || first["wanted"] != false || first["need"] != "none" || first["shortage"] != float64(0) {
		t.Fatalf("first = %v", first)
	}
	if first["product"].(map[string]any)["id"] != s.p.Id.String() || first["product"].(map[string]any)["status"] != "active" {
		t.Fatalf("first product = %v", first["product"])
	}
	second := raw.Stocks[1]
	if second["product"].(map[string]any)["id"] != other.Id.String() {
		t.Fatalf("second = %v", second)
	}
	if _, ok := second["forecastDays"]; ok {
		t.Fatalf("forecastDays must be omitted: %v", second)
	}

	wantError(t, do(s.e, "GET", path, tokOther, ""), 404, api.ErrorCodeNotFound)
}

func TestListProductsArchived(t *testing.T) {
	s := newStockEnv(t)
	s.addProduct(t, s.hh, `{"name":"卵","unit":"個","minimumStock":0}`)
	if w := do(s.e, "POST", "/api/products/"+s.p.Id.String()+"/archive", tokOwner, ""); w.Code != 204 {
		t.Fatalf("archive: %d %s", w.Code, w.Body.String())
	}
	path := "/api/households/" + s.hh.Id.String() + "/products"

	list := func(query string) api.ProductList {
		t.Helper()
		w := do(s.e, "GET", path+query, tokMember, "")
		if w.Code != 200 {
			t.Fatalf("%s: %d %s", query, w.Code, w.Body.String())
		}
		var got api.ProductList
		decode(t, w, &got)
		return got
	}
	if got := list(""); len(got.Products) != 1 || got.Products[0].Name != "卵" || got.Products[0].Status != api.Active {
		t.Fatalf("default = %+v", got)
	}
	if got := list("?status=archived"); len(got.Products) != 1 || got.Products[0].Id != s.p.Id || got.Products[0].Status != api.Archived {
		t.Fatalf("archived = %+v", got)
	}
	wantError(t, do(s.e, "GET", path+"?status=foo", tokOwner, ""), 400, api.ErrorCodeValidation)
}

func TestReplenishAndConsume(t *testing.T) {
	s := newStockEnv(t)
	rep := "/api/products/" + s.p.Id.String() + "/replenishments"
	con := "/api/products/" + s.p.Id.String() + "/consumptions"
	now := at(0)

	if w := do(s.e, "POST", rep, tokMember, `{"quantity":5,"occurredAt":"`+now+`","note":"まとめ買い"}`); w.Code != 204 {
		t.Fatalf("replenish: %d %s", w.Code, w.Body.String())
	}
	if w := do(s.e, "POST", con, tokOwner, `{"quantity":2,"occurredAt":"`+now+`"}`); w.Code != 204 {
		t.Fatalf("consume: %d %s", w.Code, w.Body.String())
	}
	ms := s.movements(t, tokOwner)
	if len(ms) != 2 {
		t.Fatalf("movements = %+v", ms)
	}
	for _, m := range ms {
		if m.Kind == api.Replenishment && m.Note != "まとめ買い" {
			t.Fatalf("note = %q", m.Note)
		}
		if m.Kind == api.Consumption && m.Note != "" {
			t.Fatalf("omitted note must be empty: %q", m.Note)
		}
	}

	wantError(t, do(s.e, "POST", rep, tokOwner, `{"quantity":0,"occurredAt":"`+now+`"}`), 400, api.ErrorCodeValidation)
	wantError(t, do(s.e, "POST", rep, tokOwner, `{"quantity":1,"occurredAt":"`+now+`","note":"`+strings.Repeat("あ", 256)+`"}`), 400, api.ErrorCodeValidation)
	wantError(t, do(s.e, "POST", rep, tokOwner, `{"quantity":1}`), 400, api.ErrorCodeValidation)
	wantError(t, do(s.e, "POST", con, tokOwner, `{"quantity":4,"occurredAt":"`+now+`"}`), 409, api.ErrorCodeConflict)
	wantError(t, do(s.e, "POST", rep, tokOther, `{"quantity":1,"occurredAt":"`+now+`"}`), 404, api.ErrorCodeNotFound)

	s.join(t, s.hh, "other", dhousehold.RoleViewer)
	wantError(t, do(s.e, "POST", rep, tokOther, `{"quantity":1,"occurredAt":"`+now+`"}`), 403, api.ErrorCodeForbidden)
	wantError(t, do(s.e, "POST", con, tokOther, `{"quantity":1,"occurredAt":"`+now+`"}`), 403, api.ErrorCodeForbidden)
}

func TestCorrect(t *testing.T) {
	s := newStockEnv(t)
	s.move(t, "replenishments", tokOwner, 5, at(-2*time.Hour))
	s.move(t, "consumptions", tokOwner, 2, at(-time.Hour))
	var rep api.Movement
	for _, m := range s.movements(t, tokOwner) {
		if m.Kind == api.Replenishment {
			rep = m
		}
	}
	path := fmt.Sprintf("/api/movements/%d/corrections", rep.Id)

	if w := do(s.e, "POST", path, tokMember, `{"quantity":3,"reason":"数え間違い"}`); w.Code != 204 {
		t.Fatalf("correct: %d %s", w.Code, w.Body.String())
	}
	ms := s.movements(t, tokOwner)
	if len(ms) != 2 {
		t.Fatalf("correction rows must be folded: %+v", ms)
	}
	for _, m := range ms {
		if m.Id != rep.Id {
			if m.Correction != nil || m.EffectiveQuantity != m.Quantity {
				t.Fatalf("untouched row = %+v", m)
			}
			continue
		}
		if m.Quantity != 5 || m.EffectiveQuantity != 3 || m.Correction == nil || m.Correction.Quantity != 3 || m.Correction.Reason != "数え間違い" {
			t.Fatalf("corrected row = %+v", m)
		}
	}

	wantError(t, do(s.e, "POST", "/api/movements/abc/corrections", tokOwner, `{"quantity":3,"reason":"x"}`), 400, api.ErrorCodeValidation)
	wantError(t, do(s.e, "POST", "/api/movements/0/corrections", tokOwner, `{"quantity":3,"reason":"x"}`), 400, api.ErrorCodeValidation)
	wantError(t, do(s.e, "POST", "/api/movements/9999/corrections", tokOwner, `{"quantity":3,"reason":"x"}`), 404, api.ErrorCodeNotFound)
	wantError(t, do(s.e, "POST", path, tokOwner, `{"quantity":3,"reason":"   "}`), 400, api.ErrorCodeValidation)
	wantError(t, do(s.e, "POST", path, tokOwner, `{"quantity":1,"reason":"減らす"}`), 409, api.ErrorCodeConflict)
	wantError(t, do(s.e, "POST", path, tokOther, `{"quantity":3,"reason":"x"}`), 404, api.ErrorCodeNotFound)
}

func TestCorrectViewerForbidden(t *testing.T) {
	env := newHouseholdEnv(t)
	hh := env.createHousehold(t, tokOwner)
	env.join(t, hh, "member", dhousehold.RoleViewer)
	p := env.addProduct(t, hh, `{"name":"牛乳","unit":"本","minimumStock":2}`)
	s := stockEnv{householdEnv: env, hh: hh, p: p}
	s.move(t, "replenishments", tokOwner, 5, at(-time.Hour))
	ms := s.movements(t, tokOwner)

	path := fmt.Sprintf("/api/movements/%d/corrections", ms[0].Id)
	wantError(t, do(s.e, "POST", path, tokMember, `{"quantity":3,"reason":"x"}`), 403, api.ErrorCodeForbidden)
}

func TestCorrectTwiceReflectsLatest(t *testing.T) {
	s := newStockEnv(t)
	s.move(t, "replenishments", tokOwner, 5, at(-time.Hour))
	id := s.movements(t, tokOwner)[0].Id
	path := fmt.Sprintf("/api/movements/%d/corrections", id)

	for _, body := range []string{`{"quantity":3,"reason":"一回目"}`, `{"quantity":4,"reason":"二回目"}`} {
		if w := do(s.e, "POST", path, tokOwner, body); w.Code != 204 {
			t.Fatalf("correct: %d %s", w.Code, w.Body.String())
		}
	}
	ms := s.movements(t, tokOwner)
	if len(ms) != 1 {
		t.Fatalf("movements = %+v", ms)
	}
	m := ms[0]
	if m.Quantity != 5 || m.EffectiveQuantity != 4 || m.Correction == nil || m.Correction.Quantity != 4 || m.Correction.Reason != "二回目" {
		t.Fatalf("row = %+v", m)
	}
}

func TestArchiveAndUnarchive(t *testing.T) {
	s := newStockEnv(t)
	archive := "/api/products/" + s.p.Id.String() + "/archive"
	unarchive := "/api/products/" + s.p.Id.String() + "/unarchive"

	wantError(t, do(s.e, "POST", archive, tokMember, ""), 403, api.ErrorCodeForbidden)
	wantError(t, do(s.e, "POST", archive, tokOther, ""), 404, api.ErrorCodeNotFound)
	if w := do(s.e, "POST", archive, tokOwner, ""); w.Code != 204 {
		t.Fatalf("archive: %d %s", w.Code, w.Body.String())
	}
	wantError(t, do(s.e, "POST", unarchive, tokMember, ""), 403, api.ErrorCodeForbidden)
	if w := do(s.e, "POST", unarchive, tokOwner, ""); w.Code != 204 {
		t.Fatalf("unarchive: %d %s", w.Code, w.Body.String())
	}

	s.move(t, "replenishments", tokOwner, 1, at(0))
	wantError(t, do(s.e, "POST", archive, tokOwner, ""), 409, api.ErrorCodeConflict)
}

func TestListMovements(t *testing.T) {
	s := newStockEnv(t)
	s.move(t, "replenishments", tokOwner, 5, at(-3*time.Hour))
	s.move(t, "consumptions", tokMember, 1, at(-time.Hour))
	s.move(t, "replenishments", tokOwner, 2, at(-2*time.Hour))
	first := s.movements(t, tokOwner)
	if w := do(s.e, "POST", fmt.Sprintf("/api/movements/%d/corrections", first[2].Id), tokOwner, `{"quantity":4,"reason":"訂正"}`); w.Code != 204 {
		t.Fatalf("correct: %d %s", w.Code, w.Body.String())
	}

	ms := s.movements(t, tokMember)
	if len(ms) != 3 {
		t.Fatalf("movements = %+v", ms)
	}
	want := []struct {
		kind  api.MovementKind
		actor string
	}{{api.Consumption, "メンバー"}, {api.Replenishment, "オーナー"}, {api.Replenishment, "オーナー"}}
	for i, w := range want {
		if ms[i].Kind != w.kind || ms[i].Actor.DisplayName != w.actor {
			t.Fatalf("row %d = %+v", i, ms[i])
		}
	}
	if ms[1].Quantity != 2 || ms[2].Quantity != 5 || ms[2].EffectiveQuantity != 4 {
		t.Fatalf("rows = %+v", ms)
	}
	wantError(t, do(s.e, "GET", "/api/products/"+s.p.Id.String()+"/movements", tokOther, ""), 404, api.ErrorCodeNotFound)
}

func TestSetWanted(t *testing.T) {
	s := newStockEnv(t)
	path := "/api/products/" + s.p.Id.String() + "/wanted"
	stocksPath := "/api/households/" + s.hh.Id.String() + "/stocks"
	first := func() map[string]any {
		t.Helper()
		w := do(s.e, "GET", stocksPath, tokOwner, "")
		var raw struct {
			Stocks []map[string]any `json:"stocks"`
		}
		decode(t, w, &raw)
		return raw.Stocks[0]
	}

	s.move(t, "replenishments", tokOwner, 10, at(-time.Hour))
	if got := first(); got["wanted"] != false || got["need"] != "none" {
		t.Fatalf("before = %v", got)
	}
	if w := do(s.e, "PUT", path, tokMember, `{"wanted":true}`); w.Code != 204 {
		t.Fatalf("set: %d %s", w.Code, w.Body.String())
	}
	if got := first(); got["wanted"] != true || got["need"] != "wanted" {
		t.Fatalf("after set = %v", got)
	}
	// 補充すると希望は解除される。
	s.move(t, "replenishments", tokOwner, 1, at(0))
	if got := first(); got["wanted"] != false || got["need"] != "none" {
		t.Fatalf("after replenish = %v", got)
	}
}

func TestSetWantedErrors(t *testing.T) {
	s := newStockEnv(t)
	path := "/api/products/" + s.p.Id.String() + "/wanted"

	// 非メンバーは 404。
	wantError(t, do(s.e, "PUT", path, tokOther, `{"wanted":true}`), 404, api.ErrorCodeNotFound)
	// 本文なし・wanted 欠落は 400。
	wantError(t, do(s.e, "PUT", path, tokOwner, ""), 400, api.ErrorCodeValidation)
	wantError(t, do(s.e, "PUT", path, tokOwner, `{}`), 400, api.ErrorCodeValidation)
	// viewer は 403。
	s.join(t, s.hh, "other", dhousehold.RoleViewer)
	wantError(t, do(s.e, "PUT", path, tokOther, `{"wanted":true}`), 403, api.ErrorCodeForbidden)
}

func TestListActivity(t *testing.T) {
	s := newStockEnv(t)
	path := "/api/households/" + s.hh.Id.String() + "/activity"

	w := do(s.e, "GET", path, tokMember, "")
	if w.Code != 200 || strings.TrimSpace(w.Body.String()) != `{"entries":[]}` {
		t.Fatalf("empty: %d %s", w.Code, w.Body.String())
	}

	s.move(t, "replenishments", tokOwner, 5, at(-2*time.Hour))
	s.move(t, "consumptions", tokMember, 1, at(-time.Hour))
	w = do(s.e, "GET", path, tokMember, "")
	var got api.ActivityList
	decode(t, w, &got)
	if w.Code != 200 || len(got.Entries) != 2 {
		t.Fatalf("entries: %d %s", w.Code, w.Body.String())
	}
	e := got.Entries[0]
	if e.Kind != api.Consumption || e.EffectiveQuantity != 1 || e.Product.Name != "牛乳" || e.Product.Unit != "本" || e.Product.Id != s.p.Id || e.Actor.DisplayName != "メンバー" {
		t.Fatalf("first = %+v", e)
	}
	wantError(t, do(s.e, "GET", path, tokOther, ""), 404, api.ErrorCodeNotFound)
}
