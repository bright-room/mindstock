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

	"github.com/gin-gonic/gin"

	apphousehold "github.com/bright-room/mindstock/server/internal/app/household"
	"github.com/bright-room/mindstock/server/internal/app/household/householdtest"
	appresident "github.com/bright-room/mindstock/server/internal/app/resident"
	"github.com/bright-room/mindstock/server/internal/domain"
	dresident "github.com/bright-room/mindstock/server/internal/domain/resident"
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
	return newEngineWith(repo, newHouseholdService())
}

func newHouseholdService() *apphousehold.Service {
	return apphousehold.NewService(householdtest.NewHouseholds(), householdtest.NewInvitations(), passTx{})
}

// newEngineWith は世帯サービスをテスト側から操作したいとき(メンバーの直接追加など)に使う。
func newEngineWith(repo *fakeRepo, hsvc *apphousehold.Service) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := appresident.NewService(repo, passTx{})
	return NewRouter(RouterDeps{
		API:  NewHandler(svc, hsvc),
		Auth: Authenticate(fakeVerifier{}, svc),
		SPA:  fstest.MapFS{},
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
