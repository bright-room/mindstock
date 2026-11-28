package httpapi

import (
	"bytes"
	"encoding/json"
	"log/slog"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

// captureLog は slog の既定ロガーをバッファに差し替え、テスト終了時に戻す。
func captureLog(t *testing.T) *bytes.Buffer {
	t.Helper()
	var buf bytes.Buffer
	prev := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(&buf, &slog.HandlerOptions{Level: slog.LevelDebug})))
	t.Cleanup(func() { slog.SetDefault(prev) })
	return &buf
}

func logLines(t *testing.T, buf *bytes.Buffer) []map[string]any {
	t.Helper()
	var out []map[string]any
	for _, line := range strings.Split(strings.TrimSpace(buf.String()), "\n") {
		if line == "" {
			continue
		}
		var m map[string]any
		if err := json.Unmarshal([]byte(line), &m); err != nil {
			t.Fatalf("decode log %q: %v", line, err)
		}
		out = append(out, m)
	}
	return out
}

func TestUnauthorizedIsLoggedWithoutToken(t *testing.T) {
	buf := captureLog(t)
	do(newEngine(newRepo()), "GET", "/api/session", "Bearer nope-secret", "")
	var found bool
	for _, l := range logLines(t, buf) {
		if l["msg"] == "unauthorized" {
			found = true
			if l["level"] != "INFO" {
				t.Errorf("level = %v, want INFO", l["level"])
			}
			if e, _ := l["error"].(string); !strings.Contains(e, "bad") {
				t.Errorf("error = %q, want wrapped cause", e)
			}
		}
	}
	if !found {
		t.Fatalf("no unauthorized log: %s", buf.String())
	}
	if strings.Contains(buf.String(), "nope-secret") {
		t.Fatalf("token leaked into log: %s", buf.String())
	}
}

func TestAccessLogRecordsPanicAs500(t *testing.T) {
	buf := captureLog(t)
	r := newTestRouter(t, testSPA)
	r.GET("/panic", func(*gin.Context) { panic("boom") })
	get(r, "/panic")
	for _, l := range logLines(t, buf) {
		if l["msg"] == "access" && l["path"] == "/panic" && l["status"] == float64(500) {
			return
		}
	}
	t.Fatalf("no access log with status 500 for panic: %s", buf.String())
}

func TestAccessLog(t *testing.T) {
	buf := captureLog(t)
	r := newTestRouter(t, testSPA)
	get(r, "/config.json")
	get(r, "/healthz")
	lines := logLines(t, buf)
	if len(lines) != 1 {
		t.Fatalf("got %d lines, want 1 (healthz skipped): %s", len(lines), buf.String())
	}
	l := lines[0]
	if l["msg"] != "access" || l["method"] != "GET" || l["path"] != "/config.json" || l["status"] != float64(200) {
		t.Fatalf("unexpected access log: %v", l)
	}
	if _, ok := l["latency"]; !ok {
		t.Fatalf("latency missing: %v", l)
	}
}
