package httpapi

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	appresident "github.com/bright-room/mindstock/server/internal/app/resident"
	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/resident"
)

// TokenVerifier は Bearer トークンを検証して subject を返す。
type TokenVerifier interface {
	Verify(ctx context.Context, raw string) (resident.AuthSubject, error)
}

// Session は認証済みリクエストの居住者状態。Registered が false なら Resident は零値。
type Session struct {
	Subject    resident.AuthSubject
	Resident   resident.Resident
	Registered bool
}

type sessionKey struct{}

// SessionFrom は Authenticate が格納した Session を返す。なければ零値。
// strict handler には *gin.Context が渡るため、その場合はリクエストの context から読む。
func SessionFrom(ctx context.Context) Session {
	if gc, ok := ctx.(*gin.Context); ok {
		ctx = gc.Request.Context()
	}
	s, _ := ctx.Value(sessionKey{}).(Session)
	return s
}

// RequireRegistered は登録済み居住者を返す。未登録なら errNotRegistered を返す。
func RequireRegistered(ctx context.Context) (resident.Resident, error) {
	s := SessionFrom(ctx)
	if !s.Registered {
		return resident.Resident{}, errNotRegistered
	}
	return s.Resident, nil
}

// Authenticate は Bearer トークンを検証し、居住者を解決して Session をリクエスト context に格納する。
// 居住者の検索が ErrNotFound 以外で失敗した場合は 500 とし、未登録扱いにはしない。
func Authenticate(v TokenVerifier, residents *appresident.Service) gin.HandlerFunc {
	return func(c *gin.Context) {
		raw, ok := bearerToken(c.GetHeader("Authorization"))
		if !ok {
			WriteError(c, fmt.Errorf("%w: missing bearer token", domain.ErrUnauthenticated))
			return
		}
		sub, err := v.Verify(c.Request.Context(), raw)
		if err != nil {
			WriteError(c, err)
			return
		}
		s := Session{Subject: sub}
		r, err := residents.Resolve(c.Request.Context(), sub)
		switch {
		case err == nil:
			s.Resident, s.Registered = r, true
		case errors.Is(err, domain.ErrNotFound):
			// 未登録として続行する。
		default:
			WriteError(c, fmt.Errorf("resolve resident: %w", err))
			return
		}
		c.Request = c.Request.WithContext(context.WithValue(c.Request.Context(), sessionKey{}, s))
		c.Next()
	}
}

func bearerToken(header string) (string, bool) {
	scheme, value, found := strings.Cut(strings.TrimSpace(header), " ")
	if !found || !strings.EqualFold(scheme, "Bearer") {
		return "", false
	}
	value = strings.TrimSpace(value)
	return value, value != ""
}

// AccessLog はリクエストごとに method・path・status・latency を slog に出す。/healthz は除く。
func AccessLog() gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.Request.URL.Path == "/healthz" {
			c.Next()
			return
		}
		start := time.Now()
		c.Next()
		slog.InfoContext(c.Request.Context(), "access",
			"method", c.Request.Method,
			"path", c.Request.URL.Path,
			"status", c.Writer.Status(),
			"latency", time.Since(start),
		)
	}
}
