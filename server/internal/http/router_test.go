package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/gin-gonic/gin"

	"github.com/bright-room/mindstock/server/internal/config"
)

func newTestRouter(t *testing.T, spa fstest.MapFS) *gin.Engine {
	t.Helper()
	gin.SetMode(gin.TestMode)
	authCfg := config.AuthConfig{Issuer: "https://issuer", ClientID: "cid", RedirectURI: "http://localhost/cb", ProjectID: "p1"}
	deny := func(c *gin.Context) { c.AbortWithStatus(http.StatusUnauthorized) }
	return NewRouter(RouterDeps{
		API:  NewHandler(nil, nil, nil, nil, nil),
		Auth: deny,
		SPA:  spa,
		PublicConfig: PublicConfig{
			Issuer:      authCfg.Issuer,
			ClientID:    authCfg.ClientID,
			RedirectURI: authCfg.RedirectURI,
			Scope:       authCfg.Scope(),
		},
	})
}

func get(r http.Handler, path string) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
	return w
}

var testSPA = fstest.MapFS{
	"index.html":    {Data: []byte("<html>spa</html>")},
	"assets/app.js": {Data: []byte("console.log(1)")},
}

func TestHealthz(t *testing.T) {
	w := get(newTestRouter(t, testSPA), "/healthz")
	if w.Code != 200 || w.Body.String() != "ok" {
		t.Fatalf("got %d %q", w.Code, w.Body.String())
	}
}

func TestConfigJSON(t *testing.T) {
	w := get(newTestRouter(t, testSPA), "/config.json")
	if w.Code != 200 {
		t.Fatalf("status %d", w.Code)
	}
	var got PublicConfig
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	want := config.AuthConfig{ProjectID: "p1"}.Scope()
	if got.Scope != want || got.ClientID != "cid" {
		t.Fatalf("got %+v want scope %q", got, want)
	}
}

func TestSPAFallback(t *testing.T) {
	r := newTestRouter(t, testSPA)
	for _, p := range []string{"/", "/auth/callback", "/onboarding"} {
		w := get(r, p)
		if w.Code != 200 || !strings.Contains(w.Body.String(), "spa") {
			t.Errorf("%s: got %d %q", p, w.Code, w.Body.String())
		}
	}
	w := get(r, "/assets/app.js")
	if w.Code != 200 || w.Body.String() != "console.log(1)" {
		t.Errorf("asset: got %d %q", w.Code, w.Body.String())
	}
}

func TestCacheControl(t *testing.T) {
	r := newTestRouter(t, testSPA)
	tests := []struct{ path, want string }{
		{"/assets/app.js", "public, max-age=31536000, immutable"},
		{"/", "no-cache"},
		{"/index.html", "no-cache"},
		{"/onboarding", "no-cache"},
		{"/config.json", "no-cache"},
	}
	for _, tt := range tests {
		w := get(r, tt.path)
		if w.Code != 200 {
			t.Errorf("%s: status %d", tt.path, w.Code)
		}
		if got := w.Header().Get("Cache-Control"); got != tt.want {
			t.Errorf("%s: Cache-Control = %q, want %q", tt.path, got, tt.want)
		}
	}
}

func TestMissingAssetIs404(t *testing.T) {
	w := get(newTestRouter(t, testSPA), "/assets/missing.js")
	if w.Code != 404 {
		t.Fatalf("status %d", w.Code)
	}
	if strings.Contains(w.Body.String(), "spa") {
		t.Fatalf("missing asset served index.html: %q", w.Body.String())
	}
	if w.Header().Get("Cache-Control") == "public, max-age=31536000, immutable" {
		t.Fatal("404 must not be cached as immutable")
	}
}

func TestSPAFallbackWithoutIndex(t *testing.T) {
	w := get(newTestRouter(t, fstest.MapFS{}), "/onboarding")
	if w.Code != 404 {
		t.Fatalf("got %d", w.Code)
	}
}

func TestUnknownAPI(t *testing.T) {
	w := get(newTestRouter(t, testSPA), "/api/unknown")
	if w.Code != 404 {
		t.Fatalf("status %d", w.Code)
	}
	var body struct{ Code string }
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil || body.Code != "not_found" {
		t.Fatalf("body %q err %v", w.Body.String(), err)
	}
}

func TestAPIRequiresAuthButPublicRoutesDoNot(t *testing.T) {
	r := newTestRouter(t, testSPA)
	if w := get(r, "/api/session"); w.Code != 401 {
		t.Fatalf("/api/session got %d", w.Code)
	}
	if w := get(r, "/config.json"); w.Code != 200 {
		t.Fatalf("/config.json got %d", w.Code)
	}
}
