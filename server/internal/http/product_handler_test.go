package httpapi

import (
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"mime/multipart"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dproduct "github.com/bright-room/mindstock/server/internal/domain/product"
	"github.com/bright-room/mindstock/server/internal/http/api"
)

func (h householdEnv) addProduct(t *testing.T, hh api.Household, body string) api.Product {
	t.Helper()
	w := do(h.e, "POST", "/api/households/"+hh.Id.String()+"/products", tokOwner, body)
	if w.Code != 201 {
		t.Fatalf("add product: %d %s", w.Code, w.Body.String())
	}
	var p api.Product
	decode(t, w, &p)
	h.wanted.Add(dhousehold.ID(hh.Id), dproduct.ID(p.Id))
	return p
}

// keys は JSON オブジェクトのキーの有無を見るためにデコードする。
func keys(t *testing.T, raw []byte) map[string]json.RawMessage {
	t.Helper()
	var m map[string]json.RawMessage
	if err := json.Unmarshal(raw, &m); err != nil {
		t.Fatalf("decode %q: %v", raw, err)
	}
	return m
}

// doMultipart は field という名前のファイルパートに data を載せて送る。
func doMultipart(e *gin.Engine, method, path, token, field string, data []byte) *httptest.ResponseRecorder {
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	fw, err := mw.CreateFormFile(field, "image.png")
	if err != nil {
		panic(err)
	}
	if _, err := fw.Write(data); err != nil {
		panic(err)
	}
	if err := mw.Close(); err != nil {
		panic(err)
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	req.Header.Set("Authorization", token)
	w := httptest.NewRecorder()
	e.ServeHTTP(w, req)
	return w
}

func pngBytes(t *testing.T) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := png.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 4, 4))); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestAddCustomProduct(t *testing.T) {
	env := newHouseholdEnv(t)
	hh := env.createHousehold(t, tokOwner)
	env.join(t, hh, "member", dhousehold.RoleViewer)
	path := "/api/households/" + hh.Id.String() + "/products"

	w := do(env.e, "POST", path, tokOwner, `{"name":" 牛乳 ","unit":"本","minimumStock":2,"jan":"`+janSeeded+`"}`)
	if w.Code != 201 {
		t.Fatalf("with jan: %d %s", w.Code, w.Body.String())
	}
	var p api.Product
	decode(t, w, &p)
	if p.Name != "牛乳" || p.Unit != "本" || p.MinimumStock != 2 || p.HouseholdId != hh.Id || p.Jan == nil || *p.Jan != janSeeded {
		t.Fatalf("product = %+v", p)
	}
	if _, ok := keys(t, w.Body.Bytes())["imageUrl"]; ok {
		t.Fatalf("imageUrl must be omitted: %s", w.Body.String())
	}

	w = do(env.e, "POST", path, tokOwner, `{"name":"卵","unit":"個","minimumStock":0}`)
	if w.Code != 201 {
		t.Fatalf("without jan: %d %s", w.Code, w.Body.String())
	}
	if _, ok := keys(t, w.Body.Bytes())["jan"]; ok {
		t.Fatalf("jan must be omitted: %s", w.Body.String())
	}

	body := `{"name":"卵","unit":"個","minimumStock":0}`
	wantError(t, do(env.e, "POST", path, tokMember, body), 403, api.ErrorCodeForbidden)
	wantError(t, do(env.e, "POST", path, tokOther, body), 404, api.ErrorCodeNotFound)
	wantError(t, do(env.e, "POST", path, tokOwner, `{"name":"別の牛乳","unit":"本","minimumStock":1,"jan":"`+janSeeded+`"}`), 409, api.ErrorCodeConflict)
	wantError(t, do(env.e, "POST", path, tokOwner, `{"name":"牛乳","unit":"本","minimumStock":1,"jan":"4901234567890"}`), 400, api.ErrorCodeValidation)
	wantError(t, do(env.e, "POST", path, tokOwner, `{"name":"牛乳","unit":"本","minimumStock":-1}`), 400, api.ErrorCodeValidation)
}

func TestAdoptProduct(t *testing.T) {
	env := newHouseholdEnv(t)
	item := catalogItem(t, janSeeded, "緑茶")
	env.catalog.Seed(item)
	hh := env.createHousehold(t, tokOwner)
	path := "/api/households/" + hh.Id.String() + "/products/adoptions"

	// 採用時に直した名前で作られる
	w := do(env.e, "POST", path, tokOwner, `{"catalogItemId":"`+item.ID.String()+`","name":" 緑茶 2L ","unit":"本","minimumStock":1}`)
	if w.Code != 201 {
		t.Fatalf("status = %d %s", w.Code, w.Body.String())
	}
	var p api.Product
	decode(t, w, &p)
	if p.Name != "緑茶 2L" || p.Unit != "本" || p.MinimumStock != 1 || p.Jan == nil || *p.Jan != janSeeded {
		t.Fatalf("product = %+v", p)
	}

	unknown := catalogItem(t, janUnseeded, "未登録")
	w = do(env.e, "POST", path, tokOwner, `{"catalogItemId":"`+unknown.ID.String()+`","name":"未登録","unit":"本","minimumStock":1}`)
	wantError(t, w, 404, api.ErrorCodeNotFound)
	w = do(env.e, "POST", path, tokOwner, `{"catalogItemId":"`+item.ID.String()+`","name":"`+strings.Repeat("あ", 151)+`","unit":"本","minimumStock":1}`)
	wantError(t, w, 400, api.ErrorCodeValidation)
}

func TestListProducts(t *testing.T) {
	env := newHouseholdEnv(t)
	hh := env.createHousehold(t, tokOwner)
	path := "/api/households/" + hh.Id.String() + "/products"

	w := do(env.e, "GET", path, tokOwner, "")
	if got := strings.TrimSpace(w.Body.String()); w.Code != 200 || got != `{"products":[]}` {
		t.Fatalf("empty: %d %s", w.Code, got)
	}

	withImage := env.addProduct(t, hh, `{"name":"牛乳","unit":"本","minimumStock":2}`)
	env.addProduct(t, hh, `{"name":"卵","unit":"個","minimumStock":0}`)
	if w := doMultipart(env.e, "PUT", "/api/products/"+withImage.Id.String()+"/image", tokOwner, "image", pngBytes(t)); w.Code != 200 {
		t.Fatalf("upload: %d %s", w.Code, w.Body.String())
	}

	w = do(env.e, "GET", path, tokOwner, "")
	if w.Code != 200 {
		t.Fatalf("status = %d %s", w.Code, w.Body.String())
	}
	var raw struct {
		Products []json.RawMessage `json:"products"`
	}
	decode(t, w, &raw)
	if len(raw.Products) != 2 {
		t.Fatalf("products = %s", w.Body.String())
	}
	if u, ok := keys(t, raw.Products[0])["imageUrl"]; !ok || !strings.Contains(string(u), "https://images.test/") {
		t.Fatalf("first must have imageUrl: %s", raw.Products[0])
	}
	if _, ok := keys(t, raw.Products[1])["imageUrl"]; ok {
		t.Fatalf("second must not have imageUrl: %s", raw.Products[1])
	}

	wantError(t, do(env.e, "GET", path, tokOther, ""), 404, api.ErrorCodeNotFound)
}

func TestChangeProductSettings(t *testing.T) {
	env := newHouseholdEnv(t)
	hh := env.createHousehold(t, tokOwner)
	env.join(t, hh, "member", dhousehold.RoleMember)
	p := env.addProduct(t, hh, `{"name":"牛乳","unit":"本","minimumStock":2}`)
	path := "/api/products/" + p.Id.String() + "/settings"

	w := do(env.e, "PUT", path, tokOwner, `{"name":"低脂肪乳","unit":"パック","minimumStock":3}`)
	if w.Code != 200 {
		t.Fatalf("status = %d %s", w.Code, w.Body.String())
	}
	var got api.Product
	decode(t, w, &got)
	if got.Unit != "パック" || got.MinimumStock != 3 || got.Name != "低脂肪乳" {
		t.Fatalf("product = %+v", got)
	}

	wantError(t, do(env.e, "PUT", path, tokMember, `{"name":"牛乳","unit":"本","minimumStock":1}`), 403, api.ErrorCodeForbidden)
	wantError(t, do(env.e, "PUT", path, tokOther, `{"name":"牛乳","unit":"本","minimumStock":1}`), 404, api.ErrorCodeNotFound)
	wantError(t, do(env.e, "PUT", path, tokOwner, `{"name":"牛乳","unit":"`+strings.Repeat("あ", 11)+`","minimumStock":1}`), 400, api.ErrorCodeValidation)
	wantError(t, do(env.e, "PUT", path, tokOwner, `{"name":"  ","unit":"本","minimumStock":1}`), 400, api.ErrorCodeValidation)
	wantError(t, do(env.e, "PUT", path, tokOwner, `{"name":"牛乳","unit":"本","minimumStock":1,"jan":"4901234567890"}`), 400, api.ErrorCodeValidation)

	t.Run("JAN を付ける・外す", func(t *testing.T) {
		w := do(env.e, "PUT", path, tokOwner, `{"name":"牛乳","unit":"本","minimumStock":1,"jan":"4901234567894"}`)
		if w.Code != 200 {
			t.Fatalf("status = %d %s", w.Code, w.Body.String())
		}
		var got api.Product
		decode(t, w, &got)
		if got.Jan == nil || *got.Jan != "4901234567894" {
			t.Fatalf("jan = %v", got.Jan)
		}
		w = do(env.e, "PUT", path, tokOwner, `{"name":"牛乳","unit":"本","minimumStock":1}`)
		if w.Code != 200 {
			t.Fatalf("status = %d %s", w.Code, w.Body.String())
		}
		got = api.Product{}
		decode(t, w, &got)
		if got.Jan != nil {
			t.Fatalf("jan = %v, want none", *got.Jan)
		}
	})
	t.Run("世帯内で JAN が重なると 409", func(t *testing.T) {
		env.addProduct(t, hh, `{"name":"卵","unit":"個","minimumStock":1,"jan":"4912345678904"}`)
		wantError(t, do(env.e, "PUT", path, tokOwner, `{"name":"牛乳","unit":"本","minimumStock":1,"jan":"4912345678904"}`), 409, api.ErrorCodeConflict)
	})
}

func TestUploadProductImage(t *testing.T) {
	env := newHouseholdEnv(t)
	hh := env.createHousehold(t, tokOwner)
	env.join(t, hh, "member", dhousehold.RoleMember)
	p := env.addProduct(t, hh, `{"name":"牛乳","unit":"本","minimumStock":2}`)
	path := "/api/products/" + p.Id.String() + "/image"

	w := doMultipart(env.e, "PUT", path, tokOwner, "image", pngBytes(t))
	if w.Code != 200 {
		t.Fatalf("status = %d %s", w.Code, w.Body.String())
	}
	var got api.Product
	decode(t, w, &got)
	if got.ImageUrl == nil || !strings.HasPrefix(*got.ImageUrl, "https://images.test/") {
		t.Fatalf("product = %+v", got)
	}

	t.Run("image パート無し", func(t *testing.T) {
		wantError(t, doMultipart(env.e, "PUT", path, tokOwner, "photo", pngBytes(t)), 400, api.ErrorCodeValidation)
	})
	t.Run("multipart でない", func(t *testing.T) {
		wantError(t, do(env.e, "PUT", path, tokOwner, `{}`), 400, api.ErrorCodeValidation)
	})
	t.Run("9 MiB 超", func(t *testing.T) {
		wantError(t, doMultipart(env.e, "PUT", path, tokOwner, "image", make([]byte, 9<<20+1)), 400, api.ErrorCodeValidation)
	})
	t.Run("member", func(t *testing.T) {
		wantError(t, doMultipart(env.e, "PUT", path, tokMember, "image", pngBytes(t)), 403, api.ErrorCodeForbidden)
	})
	t.Run("他世帯", func(t *testing.T) {
		wantError(t, doMultipart(env.e, "PUT", path, tokOther, "image", pngBytes(t)), 404, api.ErrorCodeNotFound)
	})
}

func TestRemoveProductImage(t *testing.T) {
	env := newHouseholdEnv(t)
	hh := env.createHousehold(t, tokOwner)
	p := env.addProduct(t, hh, `{"name":"牛乳","unit":"本","minimumStock":2}`)
	path := "/api/products/" + p.Id.String() + "/image"
	if w := doMultipart(env.e, "PUT", path, tokOwner, "image", pngBytes(t)); w.Code != 200 {
		t.Fatalf("upload: %d %s", w.Code, w.Body.String())
	}

	w := do(env.e, "DELETE", path, tokOwner, "")
	if w.Code != 200 {
		t.Fatalf("status = %d %s", w.Code, w.Body.String())
	}
	if _, ok := keys(t, w.Body.Bytes())["imageUrl"]; ok {
		t.Fatalf("imageUrl must be omitted: %s", w.Body.String())
	}
}

func TestProductEndpoints_Unregistered(t *testing.T) {
	env := newHouseholdEnv(t)
	hh := env.createHousehold(t, tokOwner)
	w := do(env.e, "GET", "/api/households/"+hh.Id.String()+"/products", "Bearer good-nobody", "")
	wantError(t, w, 403, api.ErrorCodeNotRegistered)
}

// quantityOf は在庫一覧から商品の在庫数を引く。
func (h householdEnv) quantityOf(t *testing.T, hh api.Household, pid string) int32 {
	t.Helper()
	w := do(h.e, "GET", "/api/households/"+hh.Id.String()+"/stocks", tokOwner, "")
	if w.Code != 200 {
		t.Fatalf("stocks: %d %s", w.Code, w.Body.String())
	}
	var list api.StockList
	decode(t, w, &list)
	for _, s := range list.Stocks {
		if s.Product.Id.String() == pid {
			return s.Quantity
		}
	}
	t.Fatalf("product %s not in stocks", pid)
	return 0
}

func TestAddProduct_InitialQuantity(t *testing.T) {
	env := newHouseholdEnv(t)
	item := catalogItem(t, janSeeded, "緑茶")
	env.catalog.Seed(item)
	hh := env.createHousehold(t, tokOwner)
	customPath := "/api/households/" + hh.Id.String() + "/products"
	adoptPath := customPath + "/adoptions"

	var p api.Product
	w := do(env.e, "POST", customPath, tokOwner, `{"name":"卵","unit":"個","minimumStock":0,"initialQuantity":4}`)
	if w.Code != 201 {
		t.Fatalf("custom: %d %s", w.Code, w.Body.String())
	}
	decode(t, w, &p)
	if got := env.quantityOf(t, hh, p.Id.String()); got != 4 {
		t.Errorf("custom quantity = %d, want 4", got)
	}

	w = do(env.e, "POST", adoptPath, tokOwner, `{"catalogItemId":"`+item.ID.String()+`","name":"緑茶","unit":"本","minimumStock":1,"initialQuantity":4}`)
	if w.Code != 201 {
		t.Fatalf("adopt: %d %s", w.Code, w.Body.String())
	}
	decode(t, w, &p)
	if got := env.quantityOf(t, hh, p.Id.String()); got != 4 {
		t.Errorf("adopt quantity = %d, want 4", got)
	}

	w = do(env.e, "POST", customPath, tokOwner, `{"name":"牛乳","unit":"本","minimumStock":0,"initialQuantity":0}`)
	if w.Code != 201 {
		t.Fatalf("zero: %d %s", w.Code, w.Body.String())
	}
	decode(t, w, &p)
	if got := env.quantityOf(t, hh, p.Id.String()); got != 0 {
		t.Errorf("zero quantity = %d, want 0", got)
	}

	for _, n := range []string{"-1", "1000000"} {
		wantError(t, do(env.e, "POST", customPath, tokOwner, `{"name":"範囲外","unit":"個","minimumStock":0,"initialQuantity":`+n+`}`), 400, api.ErrorCodeValidation)
	}
	w = do(env.e, "GET", customPath, tokOwner, "")
	if strings.Contains(w.Body.String(), "範囲外") {
		t.Errorf("product must not be created on 400: %s", w.Body.String())
	}
}
