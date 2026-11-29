package httpapi

import (
	"bufio"
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/bright-room/mindstock/server/internal/app"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dproduct "github.com/bright-room/mindstock/server/internal/domain/product"
	"github.com/bright-room/mindstock/server/internal/http/api"
)

// testPingInterval はテスト用の ping 間隔。
const testPingInterval = 50 * time.Millisecond

func eventsPath(hid string) string { return "/api/households/" + hid + "/events" }

// openStream は SSE を開き、200 を確かめてからストリームの読み手を返す。
// 不具合で読みが止まってもテストが固まらないよう、リクエストに期限を付ける。
func openStream(t *testing.T, h householdEnv, path, token string) (*http.Response, *bufio.Reader) {
	t.Helper()
	srv := httptest.NewServer(h.e)
	t.Cleanup(srv.Close)
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	t.Cleanup(cancel)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, srv.URL+path, nil)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", token)
	res, err := srv.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = res.Body.Close() })
	if res.StatusCode != http.StatusOK {
		b, _ := io.ReadAll(res.Body)
		t.Fatalf("status = %d (%s)", res.StatusCode, b)
	}
	return res, bufio.NewReader(res.Body)
}

// readFrame は空行までの 1 フレームを返す。
func readFrame(r *bufio.Reader) (string, error) {
	var b strings.Builder
	for {
		line, err := r.ReadString('\n')
		if err != nil {
			return b.String() + line, err
		}
		if line == "\n" {
			return b.String(), nil
		}
		b.WriteString(line)
	}
}

// readEvent はコメント(ping)を読み飛ばし、次のイベントのフレームを返す。
func readEvent(t *testing.T, r *bufio.Reader) string {
	t.Helper()
	for {
		f, err := readFrame(r)
		if err != nil {
			t.Fatalf("read frame: %q, %v", f, err)
		}
		if !strings.HasPrefix(f, ":") {
			return f
		}
	}
}

// expectEOF はコメントを読み飛ばし、ストリームが閉じられることを確かめる。
func expectEOF(t *testing.T, r *bufio.Reader) {
	t.Helper()
	for {
		f, err := readFrame(r)
		if errors.Is(err, io.EOF) && f == "" {
			return
		}
		if err != nil {
			t.Fatalf("read: %q, %v (want EOF)", f, err)
		}
		if !strings.HasPrefix(f, ":") {
			t.Fatalf("unexpected frame %q (want EOF)", f)
		}
	}
}

func TestEvents_StreamsStockChanged(t *testing.T) {
	h := newHouseholdEnv(t)
	hh := h.createHousehold(t, tokOwner)
	res, r := openStream(t, h, eventsPath(hh.Id.String()), tokOwner)
	for k, want := range map[string]string{
		"Content-Type":      "text/event-stream",
		"Cache-Control":     "no-cache",
		"X-Accel-Buffering": "no",
	} {
		if got := res.Header.Get(k); got != want {
			t.Errorf("%s = %q, want %q", k, got, want)
		}
	}

	pid := dproduct.NewID()
	h.broker.Publish(app.StockChanged{Household: dhousehold.ID(hh.Id), Product: pid})
	want := "event: stock.changed\ndata: {\"productId\":\"" + pid.String() + "\"}\n"
	if got := readEvent(t, r); got != want {
		t.Fatalf("frame = %q, want %q", got, want)
	}
}

func TestEvents_OtherEventNames(t *testing.T) {
	h := newHouseholdEnv(t)
	hh := h.createHousehold(t, tokOwner)
	_, r := openStream(t, h, eventsPath(hh.Id.String()), tokOwner)
	hid := dhousehold.ID(hh.Id)
	pid := dproduct.NewID()

	h.broker.Publish(app.ProductChanged{Household: hid, Product: pid})
	if got, want := readEvent(t, r), "event: product.changed\ndata: {\"productId\":\""+pid.String()+"\"}\n"; got != want {
		t.Fatalf("frame = %q, want %q", got, want)
	}
	h.broker.Publish(app.HouseholdChanged{Household: hid})
	if got, want := readEvent(t, r), "event: household.changed\ndata: {}\n"; got != want {
		t.Fatalf("frame = %q, want %q", got, want)
	}
}

func TestEvents_SendsPing(t *testing.T) {
	h := newHouseholdEnv(t)
	hh := h.createHousehold(t, tokOwner)
	_, r := openStream(t, h, eventsPath(hh.Id.String()), tokOwner)
	f, err := readFrame(r)
	if err != nil || f != ": ping\n" {
		t.Fatalf("frame = %q, %v", f, err)
	}
}

func TestEvents_NonMemberIs404(t *testing.T) {
	h := newHouseholdEnv(t)
	hh := h.createHousehold(t, tokOwner)
	wantError(t, do(h.e, "GET", eventsPath(hh.Id.String()), tokOther, ""), 404, api.ErrorCodeNotFound)
}

func TestEvents_UnregisteredIs403(t *testing.T) {
	h := newHouseholdEnv(t)
	hh := h.createHousehold(t, tokOwner)
	wantError(t, do(h.e, "GET", eventsPath(hh.Id.String()), "Bearer good-unregistered", ""), 403, api.ErrorCodeNotRegistered)
}

func TestEvents_InvalidHouseholdIDIs400(t *testing.T) {
	h := newHouseholdEnv(t)
	wantError(t, do(h.e, "GET", eventsPath("not-a-uuid"), tokOwner, ""), 400, api.ErrorCodeValidation)
}

func TestEvents_RevokedThenClosed(t *testing.T) {
	h := newHouseholdEnv(t)
	hh := h.createHousehold(t, tokOwner)
	h.join(t, hh, "member", dhousehold.RoleMember)
	_, r := openStream(t, h, eventsPath(hh.Id.String()), tokMember)

	h.broker.Publish(app.MembershipRevoked{Household: dhousehold.ID(hh.Id), Resident: h.resident(t, "member").ID})
	if got, want := readEvent(t, r), "event: membership.revoked\ndata: {}\n"; got != want {
		t.Fatalf("frame = %q, want %q", got, want)
	}
	expectEOF(t, r)
}

func TestEvents_ShutdownEndsStream(t *testing.T) {
	h := newHouseholdEnv(t)
	hh := h.createHousehold(t, tokOwner)
	_, r := openStream(t, h, eventsPath(hh.Id.String()), tokOwner)

	start := time.Now()
	h.broker.Shutdown()
	expectEOF(t, r)
	if d := time.Since(start); d > time.Second {
		t.Fatalf("stream ended after %v, want within 1s", d)
	}
}
