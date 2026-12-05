package httpapi

import (
	"errors"
	"log/slog"
	"net/http"

	"github.com/gin-gonic/gin"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/http/api"
)

// errNotRegistered は居住者未登録のセッションで登録必須の操作を行ったことを表す。
var errNotRegistered = errors.New("resident is not registered")

const internalMessage = "internal error"

// WriteError は err を {"code","message"} 形式のレスポンスに変換して書き、リクエストを打ち切る。
func WriteError(c *gin.Context, err error) {
	status, code, msg := classify(err)
	switch status {
	case http.StatusInternalServerError:
		slog.ErrorContext(c.Request.Context(), "internal error", "error", err, "method", c.Request.Method, "path", c.Request.URL.Path)
	case http.StatusUnauthorized:
		// 原因だけを残す。トークン自体は err に含めないこと。
		slog.InfoContext(c.Request.Context(), "unauthorized", "error", err, "method", c.Request.Method, "path", c.Request.URL.Path)
	}
	c.AbortWithStatusJSON(status, api.Error{Code: code, Message: msg})
}

func classify(err error) (int, api.ErrorCode, string) {
	switch {
	case errors.Is(err, domain.ErrValidation):
		return http.StatusBadRequest, api.ErrorCodeValidation, err.Error()
	case errors.Is(err, errNotRegistered):
		return http.StatusForbidden, api.ErrorCodeNotRegistered, "resident is not registered"
	case errors.Is(err, domain.ErrForbidden):
		return http.StatusForbidden, api.ErrorCodeForbidden, "forbidden"
	case errors.Is(err, domain.ErrNotFound):
		return http.StatusNotFound, api.ErrorCodeNotFound, "not found"
	case errors.Is(err, domain.ErrConflict):
		return http.StatusConflict, api.ErrorCodeConflict, "conflict"
	case errors.Is(err, domain.ErrTooManyAttempts):
		return http.StatusTooManyRequests, api.ErrorCodeTooManyRequests, "too many attempts"
	case errors.Is(err, domain.ErrUnauthenticated):
		return http.StatusUnauthorized, api.ErrorCodeUnauthorized, "invalid or missing token"
	default:
		return http.StatusInternalServerError, api.ErrorCodeInternal, internalMessage
	}
}
