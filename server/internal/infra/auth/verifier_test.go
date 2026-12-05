package auth

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/lestrrat-go/jwx/v4/jwa"
	"github.com/lestrrat-go/jwx/v4/jwk"
	"github.com/lestrrat-go/jwx/v4/jws"
	"github.com/lestrrat-go/jwx/v4/jwt"

	"github.com/bright-room/mindstock/server/internal/domain"
)

const (
	testIssuer   = "https://idp.example.test"
	testAudience = "mindstock-api"
	testKid      = "key-1"
)

type fixture struct {
	priv     *rsa.PrivateKey
	verifier *Verifier
	set      jwk.Set
	mu       sync.Mutex
	fetches  int
}

func (f *fixture) fetchCount() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.fetches
}

// addKey は新しい RSA 鍵(kid 付き)を JWKS に追加して秘密鍵を返す。
func (f *fixture) addKey(t *testing.T, kid string) *rsa.PrivateKey {
	t.Helper()
	priv, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	pub, err := jwk.Import[jwk.Key](priv.Public())
	if err != nil {
		t.Fatal(err)
	}
	if err := pub.Set(jwk.KeyIDKey, kid); err != nil {
		t.Fatal(err)
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if err := f.set.AddKey(pub); err != nil {
		t.Fatal(err)
	}
	return priv
}

// newFixture は RSA 鍵を生成し、公開鍵のみを JWKS として配信する(alg は載せない)。
func newFixture(t *testing.T) *fixture {
	t.Helper()
	priv, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	pub, err := jwk.Import[jwk.Key](priv.Public())
	if err != nil {
		t.Fatal(err)
	}
	if err := pub.Set(jwk.KeyIDKey, testKid); err != nil {
		t.Fatal(err)
	}
	set := jwk.NewSet()
	if err := set.AddKey(pub); err != nil {
		t.Fatal(err)
	}
	f := &fixture{priv: priv, set: set}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		f.mu.Lock()
		defer f.mu.Unlock()
		f.fetches++
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(f.set)
	}))
	t.Cleanup(srv.Close)

	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	v, err := NewVerifier(ctx, srv.URL, testIssuer, testAudience)
	if err != nil {
		t.Fatalf("NewVerifier: %v", err)
	}
	f.verifier = v
	return f
}

type claims struct {
	issuer   string
	audience string
	subject  string
	exp      *time.Time
}

func validClaims() claims {
	exp := time.Now().Add(time.Hour)
	return claims{issuer: testIssuer, audience: testAudience, subject: "user-123", exp: &exp}
}

func sign(t *testing.T, c claims, alg jwa.SignatureAlgorithm, key any, kid string) string {
	t.Helper()
	b := jwt.NewBuilder().Issuer(c.issuer).Audience([]string{c.audience}).Subject(c.subject)
	if c.exp != nil {
		b = b.Expiration(*c.exp)
	}
	tok, err := b.Build()
	if err != nil {
		t.Fatal(err)
	}
	hdr := jws.NewHeaders()
	if err := hdr.Set(jws.KeyIDKey, kid); err != nil {
		t.Fatal(err)
	}
	raw, err := jwt.Sign(tok, jwt.WithKey(alg, key, jws.WithProtectedHeaders(hdr)))
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

func TestVerify_OK(t *testing.T) {
	f := newFixture(t)
	raw := sign(t, validClaims(), jwa.RS256(), f.priv, testKid)
	got, err := f.verifier.Verify(context.Background(), raw)
	if err != nil {
		t.Fatalf("Verify: %v", err)
	}
	if got.String() != "user-123" {
		t.Errorf("subject = %q, want user-123", got.String())
	}
}

func TestVerify_Leeway(t *testing.T) {
	f := newFixture(t)
	c := validClaims()
	exp := time.Now().Add(-20 * time.Second)
	c.exp = &exp
	raw := sign(t, c, jwa.RS256(), f.priv, testKid)
	if _, err := f.verifier.Verify(context.Background(), raw); err != nil {
		t.Errorf("exp 20s ago should be accepted: %v", err)
	}
}

func TestVerify_Rejects(t *testing.T) {
	f := newFixture(t)
	past := time.Now().Add(-31 * time.Second)
	hmacKey := []byte("0123456789abcdef0123456789abcdef")

	tests := []struct {
		name string
		make func(t *testing.T) string
	}{
		{"exp が 31 秒前", func(t *testing.T) string {
			c := validClaims()
			c.exp = &past
			return sign(t, c, jwa.RS256(), f.priv, testKid)
		}},
		{"別 audience", func(t *testing.T) string {
			c := validClaims()
			c.audience = "other"
			return sign(t, c, jwa.RS256(), f.priv, testKid)
		}},
		{"別 issuer", func(t *testing.T) string {
			c := validClaims()
			c.issuer = "https://evil.example.test"
			return sign(t, c, jwa.RS256(), f.priv, testKid)
		}},
		{"HS256 署名", func(t *testing.T) string {
			return sign(t, validClaims(), jwa.HS256(), hmacKey, testKid)
		}},
		{"RS512 署名", func(t *testing.T) string {
			return sign(t, validClaims(), jwa.RS512(), f.priv, testKid)
		}},
		{"未知の kid", func(t *testing.T) string {
			return sign(t, validClaims(), jwa.RS256(), f.priv, "unknown")
		}},
		{"sub が空白", func(t *testing.T) string {
			c := validClaims()
			c.subject = "   "
			return sign(t, c, jwa.RS256(), f.priv, testKid)
		}},
		{"exp なし", func(t *testing.T) string {
			c := validClaims()
			c.exp = nil
			return sign(t, c, jwa.RS256(), f.priv, testKid)
		}},
		{"トークンでない文字列", func(*testing.T) string { return "not-a-jwt" }},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			raw := tt.make(t)
			_, err := f.verifier.Verify(context.Background(), raw)
			// エラーは http 層で 401 の原因としてログに出るため、トークン本体を含めてはならない。
			if err != nil && strings.Contains(err.Error(), raw) {
				t.Errorf("error message contains the raw token: %v", err)
			}
			if !errors.Is(err, ErrInvalidToken) {
				t.Errorf("error = %v, want ErrInvalidToken", err)
			}
			if !errors.Is(err, domain.ErrUnauthenticated) {
				t.Errorf("error = %v, want domain.ErrUnauthenticated", err)
			}
		})
	}
}

func TestNewVerifier_UnreachableJWKS(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "boom", http.StatusInternalServerError)
	}))
	defer srv.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if _, err := NewVerifier(ctx, srv.URL, testIssuer, testAudience); err == nil {
		t.Error("NewVerifier should fail when the initial JWKS fetch fails")
	}
}

func TestVerify_KeyRotation(t *testing.T) {
	f := newFixture(t)
	newPriv := f.addKey(t, "key-2")
	raw := sign(t, validClaims(), jwa.RS256(), newPriv, "key-2")
	if _, err := f.verifier.Verify(context.Background(), raw); err != nil {
		t.Errorf("token signed with rotated-in key should verify after refresh: %v", err)
	}
}

func TestVerify_UnknownKidRefreshIsRateLimited(t *testing.T) {
	f := newFixture(t)
	before := f.fetchCount()
	raw := sign(t, validClaims(), jwa.RS256(), f.priv, "unknown")
	for range 3 {
		if _, err := f.verifier.Verify(context.Background(), raw); !errors.Is(err, ErrInvalidToken) {
			t.Fatalf("error = %v, want ErrInvalidToken", err)
		}
	}
	if extra := f.fetchCount() - before; extra > 1 {
		t.Errorf("extra JWKS fetches = %d, want at most 1", extra)
	}
}
