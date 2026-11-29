package httpapi

import (
	"net/url"
	"strings"
	"testing"

	"github.com/bright-room/mindstock/server/internal/domain/barcode"
	dcatalog "github.com/bright-room/mindstock/server/internal/domain/catalog"
	"github.com/bright-room/mindstock/server/internal/http/api"
)

const (
	janSeeded   = "4901234567894"
	janUnseeded = "4901234567900"
)

func catalogItem(t *testing.T, jan, name string) dcatalog.Item {
	t.Helper()
	j, err := barcode.NewJAN(jan)
	if err != nil {
		t.Fatal(err)
	}
	n, err := dcatalog.NewItemName(name)
	if err != nil {
		t.Fatal(err)
	}
	return dcatalog.Item{ID: dcatalog.NewItemID(), JAN: j, Name: n}
}

func TestSearchCatalog(t *testing.T) {
	env := newHouseholdEnv(t)
	env.catalog.Seed(
		catalogItem(t, janSeeded, "緑茶"),
		catalogItem(t, janUnseeded, "コーヒー"),
	)

	w := do(env.e, "GET", "/api/catalog/items?q="+url.QueryEscape("茶"), tokOwner, "")
	if w.Code != 200 {
		t.Fatalf("status = %d %s", w.Code, w.Body.String())
	}
	var list api.CatalogItemList
	decode(t, w, &list)
	if len(list.Items) != 1 || list.Items[0].Name != "緑茶" || list.Items[0].Jan != janSeeded {
		t.Fatalf("items = %+v", list.Items)
	}

	w = do(env.e, "GET", "/api/catalog/items?q="+url.QueryEscape("該当なし"), tokOwner, "")
	if got := strings.TrimSpace(w.Body.String()); w.Code != 200 || got != `{"items":[]}` {
		t.Fatalf("empty: %d %s", w.Code, got)
	}

	for name, query := range map[string]string{
		"q 無し":    "",
		"空白のみ":    "?q=" + url.QueryEscape("   "),
		"61 文字":   "?q=" + url.QueryEscape(strings.Repeat("あ", 61)),
		"limit=0": "?q=" + url.QueryEscape("茶") + "&limit=0",
	} {
		t.Run(name, func(t *testing.T) {
			wantError(t, do(env.e, "GET", "/api/catalog/items"+query, tokOwner, ""), 400, api.ErrorCodeValidation)
		})
	}
}

func TestLookupCatalogByJan(t *testing.T) {
	env := newHouseholdEnv(t)
	env.catalog.Seed(catalogItem(t, janSeeded, "緑茶"))

	w := do(env.e, "GET", "/api/catalog/items/by-jan/"+janSeeded, tokOwner, "")
	if w.Code != 200 {
		t.Fatalf("status = %d %s", w.Code, w.Body.String())
	}
	var it api.CatalogItem
	decode(t, w, &it)
	if it.Name != "緑茶" || it.Jan != janSeeded {
		t.Fatalf("item = %+v", it)
	}

	wantError(t, do(env.e, "GET", "/api/catalog/items/by-jan/4901234567890", tokOwner, ""), 400, api.ErrorCodeValidation)
	wantError(t, do(env.e, "GET", "/api/catalog/items/by-jan/"+janUnseeded, tokOwner, ""), 404, api.ErrorCodeNotFound)
}

func TestCatalogEndpoints_Unregistered(t *testing.T) {
	w := do(newEngine(newRepo()), "GET", "/api/catalog/items?q=x", "Bearer good-nobody", "")
	wantError(t, w, 403, api.ErrorCodeNotRegistered)
}
