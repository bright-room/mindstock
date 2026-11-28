package db

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"testing"
	"time"

	"gorm.io/gorm"
)

func TestLogger_IgnoresRecordNotFound(t *testing.T) {
	var buf bytes.Buffer
	l := newLogger(slog.New(slog.NewJSONHandler(&buf, nil)))
	l.Trace(context.Background(), time.Now(), func() (string, int64) { return "SELECT 1", 0 },
		fmt.Errorf("find: %w", gorm.ErrRecordNotFound))
	if buf.Len() != 0 {
		t.Fatalf("record not found should not be logged: %s", buf.String())
	}
}

func TestLogger_ErrorIsJSON(t *testing.T) {
	var buf bytes.Buffer
	l := newLogger(slog.New(slog.NewJSONHandler(&buf, nil)))
	l.Trace(context.Background(), time.Now(), func() (string, int64) { return "SELECT 1", 0 }, errors.New("boom"))
	var m map[string]any
	if err := json.Unmarshal(bytes.TrimSpace(buf.Bytes()), &m); err != nil {
		t.Fatalf("log is not JSON: %q (%v)", buf.String(), err)
	}
	if m["level"] != "ERROR" || !strings.Contains(buf.String(), "boom") {
		t.Fatalf("unexpected log: %s", buf.String())
	}
}

func TestLogger_DoesNotLogBoundParams(t *testing.T) {
	l := newLogger(slog.Default())
	f, ok := l.(gorm.ParamsFilter)
	if !ok {
		t.Fatal("logger should implement gorm.ParamsFilter")
	}
	if _, params := f.ParamsFilter(context.Background(), "SELECT ? ", "secret-subject"); params != nil {
		t.Fatalf("params = %v, want nil", params)
	}
}
