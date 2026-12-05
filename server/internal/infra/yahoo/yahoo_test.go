package yahoo

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/barcode"
)

func mustJAN(t *testing.T, s string) barcode.JAN {
	t.Helper()
	j, err := barcode.NewJAN(s)
	if err != nil {
		t.Fatal(err)
	}
	return j
}

// serve は body を返すテスト用の API を立て、間隔の制限を外した Client を返す。受けたクエリは queries に入る。
func serve(t *testing.T, status int, body string) (*Client, *[]string) {
	t.Helper()
	var queries []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		queries = append(queries, r.URL.RawQuery)
		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(srv.Close)
	c := New("test-app-id", srv.URL)
	c.interval = 0
	return c, &queries
}

func TestLookupByJAN_Hit(t *testing.T) {
	c, queries := serve(t, http.StatusOK, `{"hits":[{"name":"【送料無料】 お〜いお茶　緑茶 [あす楽] 2L"}]}`)

	name, err := c.LookupByJAN(context.Background(), mustJAN(t, "4901085089019"))
	if err != nil {
		t.Fatal(err)
	}
	if name.String() != "お〜いお茶 緑茶 2L" {
		t.Errorf("name = %q", name.String())
	}
	if len(*queries) != 1 || !strings.Contains((*queries)[0], "appid=test-app-id") || !strings.Contains((*queries)[0], "jan_code=4901085089019") {
		t.Errorf("queries = %v", *queries)
	}
}

func TestLookupByJAN_NotFound(t *testing.T) {
	for name, body := range map[string]string{
		"0 件":     `{"hits":[]}`,
		"装飾だけの名前": `{"hits":[{"name":"【送料無料】［限定］"}]}`,
	} {
		t.Run(name, func(t *testing.T) {
			c, _ := serve(t, http.StatusOK, body)
			if _, err := c.LookupByJAN(context.Background(), mustJAN(t, "4901085089019")); !errors.Is(err, domain.ErrNotFound) {
				t.Errorf("err = %v, want ErrNotFound", err)
			}
		})
	}
}

// 利用制限や障害は「見つからない」と区別して返す(呼び出し側がログに出す)。
func TestLookupByJAN_Failure(t *testing.T) {
	for name, tc := range map[string]struct {
		status int
		body   string
	}{
		"利用制限":  {http.StatusTooManyRequests, ``},
		"壊れた応答": {http.StatusOK, `{`},
	} {
		t.Run(name, func(t *testing.T) {
			c, _ := serve(t, tc.status, tc.body)
			_, err := c.LookupByJAN(context.Background(), mustJAN(t, "4901085089019"))
			if err == nil || errors.Is(err, domain.ErrNotFound) {
				t.Errorf("err = %v, want a non-NotFound error", err)
			}
		})
	}
}

// 通信の失敗はログに出るので、エラーの文言に Client ID を含めない。
func TestLookupByJAN_NetworkErrorHidesClientID(t *testing.T) {
	srv := httptest.NewServer(http.NotFoundHandler())
	srv.Close() // 閉じたサーバへつなぎ、接続エラーにする
	c := New("secret-app-id", srv.URL)
	c.interval = 0

	_, err := c.LookupByJAN(context.Background(), mustJAN(t, "4901085089019"))
	if err == nil || errors.Is(err, domain.ErrNotFound) {
		t.Fatalf("err = %v, want a network error", err)
	}
	if strings.Contains(err.Error(), "secret-app-id") {
		t.Errorf("error leaks the client id: %v", err)
	}
}

func TestLookupByJAN_WaitsBetweenCalls(t *testing.T) {
	c, _ := serve(t, http.StatusOK, `{"hits":[{"name":"麦茶"}]}`)
	c.interval = 200 * time.Millisecond
	ctx := context.Background()
	jan := mustJAN(t, "4901085089019")

	start := time.Now()
	for range 2 {
		if _, err := c.LookupByJAN(ctx, jan); err != nil {
			t.Fatal(err)
		}
	}
	if elapsed := time.Since(start); elapsed < c.interval {
		t.Errorf("2 calls took %v, want at least %v", elapsed, c.interval)
	}
}

func TestCleanName(t *testing.T) {
	long := strings.Repeat("あ", 160)
	for raw, want := range map[string]string{
		"【送料無料】 牛乳 1000ml": "牛乳 1000ml",
		"  麦茶　　パック  [あす楽]": "麦茶 パック",
		long:               strings.Repeat("あ", 150),
		// 先頭の丸括弧は売り文句として外し、途中の丸括弧は商品の情報として残す
		"（セール）サントリー 天然水 2L 1箱（9本入）": "サントリー 天然水 2L 1箱（9本入）",
		"【送料無料】(訳あり)（セール） 麦茶":       "麦茶",
	} {
		if got := cleanName(raw); got != want {
			t.Errorf("cleanName(%q) = %q, want %q", raw, got, want)
		}
	}
}
