package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/gin-gonic/gin"

	"github.com/bright-room/mindstock/server/internal/app/apptest"
	appcatalog "github.com/bright-room/mindstock/server/internal/app/catalog"
	apphousehold "github.com/bright-room/mindstock/server/internal/app/household"
	"github.com/bright-room/mindstock/server/internal/app/household/householdtest"
	appproduct "github.com/bright-room/mindstock/server/internal/app/product"
	"github.com/bright-room/mindstock/server/internal/app/product/producttest"
	appresident "github.com/bright-room/mindstock/server/internal/app/resident"
	appstock "github.com/bright-room/mindstock/server/internal/app/stock"
	"github.com/bright-room/mindstock/server/internal/app/stock/stocktest"
	"github.com/bright-room/mindstock/server/internal/domain"
	dresident "github.com/bright-room/mindstock/server/internal/domain/resident"
	"github.com/bright-room/mindstock/server/internal/events"
	"github.com/bright-room/mindstock/server/internal/http/api"
)

type fakeRepo struct {
	byID       map[dresident.ID]dresident.Resident
	findSubErr error
}

func (f *fakeRepo) FindBySubject(_ context.Context, s dresident.AuthSubject) (dresident.Resident, error) {
	if f.findSubErr != nil {
		return dresident.Resident{}, f.findSubErr
	}
	for _, r := range f.byID {
		if r.Subject == s {
			return r, nil
		}
	}
	return dresident.Resident{}, fmt.Errorf("subject %s: %w", s, domain.ErrNotFound)
}

func (f *fakeRepo) FindByID(_ context.Context, id dresident.ID) (dresident.Resident, error) {
	r, ok := f.byID[id]
	if !ok {
		return dresident.Resident{}, fmt.Errorf("id %s: %w", id, domain.ErrNotFound)
	}
	return r, nil
}

func (f *fakeRepo) ListByIDs(_ context.Context, ids []dresident.ID) ([]dresident.Resident, error) {
	out := []dresident.Resident{}
	seen := map[dresident.ID]bool{}
	for _, id := range ids {
		if seen[id] {
			continue
		}
		seen[id] = true
		r, ok := f.byID[id]
		if !ok {
			return nil, fmt.Errorf("id %s: %w", id, domain.ErrNotFound)
		}
		out = append(out, r)
	}
	return out, nil
}

func (f *fakeRepo) Create(_ context.Context, r dresident.Resident) error {
	for _, e := range f.byID {
		if e.Subject == r.Subject {
			return fmt.Errorf("subject %s: %w", r.Subject, domain.ErrConflict)
		}
	}
	f.byID[r.ID] = r
	return nil
}

func (f *fakeRepo) Save(_ context.Context, r dresident.Resident) error {
	if _, ok := f.byID[r.ID]; !ok {
		return fmt.Errorf("id %s: %w", r.ID, domain.ErrNotFound)
	}
	f.byID[r.ID] = r
	return nil
}

type passTx struct{}

func (passTx) InTx(ctx context.Context, fn func(ctx context.Context) error) error { return fn(ctx) }

// fakeVerifier は "good-<sub>" を sub として受理し、"broken" は JWKS 障害を模擬する。
type fakeVerifier struct{}

func (fakeVerifier) Verify(_ context.Context, raw string) (dresident.AuthSubject, error) {
	switch {
	case raw == "broken":
		return dresident.AuthSubject{}, errors.New("jwks fetch failed")
	case strings.HasPrefix(raw, "good-"):
		return dresident.NewAuthSubject(strings.TrimPrefix(raw, "good-"))
	}
	return dresident.AuthSubject{}, fmt.Errorf("%w: bad", domain.ErrUnauthenticated)
}

// newEngine は本番と同じ NewRouter で組み立てる(ContextWithFallback などの設定も含めて検証するため)。
func newEngine(repo *fakeRepo) *gin.Engine {
	return newEngineWith(repo, newServices(producttest.NewCatalog()))
}

// services は居住者以外のサービス群。世帯と商品のサービスは同じ世帯リポジトリを共有する。
type services struct {
	households *apphousehold.Service
	catalog    *appcatalog.Service
	products   *appproduct.Service

	// 在庫サービスを組む材料。商品・世帯のリポジトリは上のサービスと共有する。
	hrepo     *householdtest.Households
	prepo     *producttest.Products
	movements *stocktest.Movements
	wanted    *stocktest.Wanted

	// broker は SSE エンドポイントが購読するブローカー。テストから直接 Publish する。
	broker *events.Broker
}

func newServices(cat *producttest.Catalog) services {
	hrepo := householdtest.NewHouseholds()
	prepo := producttest.NewProducts()
	images := producttest.NewImages()
	movements := stocktest.NewMovements()
	return services{
		hrepo:      hrepo,
		prepo:      prepo,
		movements:  movements,
		wanted:     stocktest.NewWanted(),
		broker:     events.NewBroker(),
		households: apphousehold.NewService(hrepo, householdtest.NewInvitations(), householdtest.NewAttempts(), passTx{}, &apptest.Recorder{}, time.Now),
		catalog:    appcatalog.NewService(cat, appcatalog.NoProductSource{}),
		products:   appproduct.NewService(prepo, hrepo, cat, movements, images, passTx{}, time.Now, &apptest.Recorder{}),
	}
}

// newEngineWith はサービスをテスト側から操作したいとき(メンバーの直接追加など)に使う。
func newEngineWith(repo *fakeRepo, s services) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := appresident.NewService(repo, s.hrepo, passTx{}, &apptest.Recorder{})
	return NewRouter(RouterDeps{
		API:  NewHandler(svc, s.households, s.catalog, s.products, appstock.NewService(s.prepo, s.movements, s.wanted, s.hrepo, repo, producttest.NewImages(), passTx{}, time.Now, &apptest.Recorder{})),
		Auth: Authenticate(fakeVerifier{}, svc),
		SPA:  fstest.MapFS{},
		// 本番(main.go)と同じ storage.MaxUploadBytes + 64 KiB。
		ImageUploadLimit: 8<<20 + 64<<10,
		// ping はテストで待てる短さにする。
		Events: NewEventsHandler(s.households, s.broker, testPingInterval),
	})
}

func newRepo() *fakeRepo { return &fakeRepo{byID: map[dresident.ID]dresident.Resident{}} }

func do(e *gin.Engine, method, path, token, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", token)
	}
	w := httptest.NewRecorder()
	e.ServeHTTP(w, req)
	return w
}

func decode(t *testing.T, w *httptest.ResponseRecorder, v any) {
	t.Helper()
	if err := json.Unmarshal(w.Body.Bytes(), v); err != nil {
		t.Fatalf("decode %q: %v", w.Body.String(), err)
	}
}

func wantError(t *testing.T, w *httptest.ResponseRecorder, status int, code api.ErrorCode) api.Error {
	t.Helper()
	if w.Code != status {
		t.Fatalf("status = %d, want %d (body %s)", w.Code, status, w.Body.String())
	}
	var e api.Error
	decode(t, w, &e)
	if e.Code != code {
		t.Fatalf("code = %q, want %q", e.Code, code)
	}
	return e
}

func TestGetSession_Unregistered(t *testing.T) {
	w := do(newEngine(newRepo()), "GET", "/api/session", "Bearer good-sub1", "")
	if w.Code != 200 {
		t.Fatalf("status = %d", w.Code)
	}
	var s api.SessionStatus
	decode(t, w, &s)
	if s.Status != api.Unregistered || s.Resident != nil {
		t.Fatalf("got %+v", s)
	}
}

func TestGetSession_Registered(t *testing.T) {
	e := newEngine(newRepo())
	do(e, "POST", "/api/residents", "Bearer good-sub1", `{"displayName":"太郎"}`)
	w := do(e, "GET", "/api/session", "bearer   good-sub1  ", "")
	if w.Code != 200 {
		t.Fatalf("status = %d", w.Code)
	}
	var s api.SessionStatus
	decode(t, w, &s)
	if s.Status != api.Registered || s.Resident == nil || s.Resident.DisplayName != "太郎" {
		t.Fatalf("got %+v", s)
	}
}

func TestNoToken(t *testing.T) {
	wantError(t, do(newEngine(newRepo()), "GET", "/api/session", "", ""), 401, api.ErrorCodeUnauthorized)
}

func TestInvalidToken(t *testing.T) {
	wantError(t, do(newEngine(newRepo()), "GET", "/api/session", "Bearer nope", ""), 401, api.ErrorCodeUnauthorized)
}

func TestVerifierInfraFailure_Is500(t *testing.T) {
	e := wantError(t, do(newEngine(newRepo()), "GET", "/api/session", "Bearer broken", ""), 500, api.ErrorCodeInternal)
	if e.Message != "internal error" {
		t.Fatalf("message = %q", e.Message)
	}
}

func TestResolveDBFailure(t *testing.T) {
	repo := newRepo()
	repo.findSubErr = errors.New("db down")
	e := wantError(t, do(newEngine(repo), "GET", "/api/session", "Bearer good-sub1", ""), 500, api.ErrorCodeInternal)
	if e.Message != "internal error" {
		t.Fatalf("message leaks detail: %q", e.Message)
	}
}

func TestRegister_Created_ThenConflict(t *testing.T) {
	repo := newRepo()
	e := newEngine(repo)
	w := do(e, "POST", "/api/residents", "Bearer good-sub1", `{"displayName":"太郎"}`)
	if w.Code != 201 {
		t.Fatalf("status = %d (%s)", w.Code, w.Body.String())
	}
	var r api.Resident
	decode(t, w, &r)
	if r.DisplayName != "太郎" {
		t.Fatalf("got %+v", r)
	}
	wantError(t, do(e, "POST", "/api/residents", "Bearer good-sub1", `{"displayName":"次郎"}`), 409, api.ErrorCodeConflict)
	if len(repo.byID) != 1 {
		t.Fatalf("rows = %d, want 1", len(repo.byID))
	}
}

func TestRegister_Invalid(t *testing.T) {
	wantError(t, do(newEngine(newRepo()), "POST", "/api/residents", "Bearer good-sub1", `{"displayName":"   "}`), 400, api.ErrorCodeValidation)
}

func TestRegister_MalformedBody(t *testing.T) {
	wantError(t, do(newEngine(newRepo()), "POST", "/api/residents", "Bearer good-sub1", `{not json`), 400, api.ErrorCodeValidation)
}

func TestRename_Unregistered(t *testing.T) {
	wantError(t, do(newEngine(newRepo()), "PATCH", "/api/residents/me", "Bearer good-sub1", `{"displayName":"x"}`), 403, api.ErrorCodeNotRegistered)
}

func TestRename_OK(t *testing.T) {
	e := newEngine(newRepo())
	do(e, "POST", "/api/residents", "Bearer good-sub1", `{"displayName":"太郎"}`)
	w := do(e, "PATCH", "/api/residents/me", "Bearer good-sub1", `{"displayName":" 花子 "}`)
	if w.Code != 200 {
		t.Fatalf("status = %d (%s)", w.Code, w.Body.String())
	}
	var r api.Resident
	decode(t, w, &r)
	if r.DisplayName != "花子" {
		t.Fatalf("got %+v", r)
	}
}
