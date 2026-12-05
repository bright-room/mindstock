// Package yahoo は Yahoo!ショッピング 商品検索(v3)API で JAN から商品名を引く。
// クレジット表示(「Webサービス by Yahoo! JAPAN」)は web の商品追加画面に出す。
package yahoo

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/barcode"
	dcatalog "github.com/bright-room/mindstock/server/internal/domain/catalog"
)

// Endpoint は商品検索(v3)API の URL。
const Endpoint = "https://shopping.yahooapis.jp/ShoppingWebService/V3/itemSearch"

const (
	requestTimeout = 3 * time.Second
	// minInterval は呼び出しの最小間隔。API の利用制限(1 クエリ/秒)に合わせる。
	minInterval = time.Second
)

// Client は app/catalog.ProductSource の実装。
type Client struct {
	appID    string
	endpoint string
	http     *http.Client
	interval time.Duration

	mu   sync.Mutex
	last time.Time
}

// New は Client ID(appid)と API の URL で Client を作る。
func New(appID, endpoint string) *Client {
	return &Client{
		appID:    appID,
		endpoint: endpoint,
		http:     &http.Client{Timeout: requestTimeout},
		interval: minInterval,
	}
}

type searchResponse struct {
	Hits []struct {
		Name string `json:"name"`
	} `json:"hits"`
}

// LookupByJAN は JAN で 1 件検索し、整形した商品名を返す。0 件・整形後に空なら domain.ErrNotFound。
func (c *Client) LookupByJAN(ctx context.Context, j barcode.JAN) (dcatalog.ItemName, error) {
	if err := c.wait(ctx); err != nil {
		return dcatalog.ItemName{}, err
	}
	q := url.Values{"appid": {c.appID}, "jan_code": {j.String()}, "results": {"1"}}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.endpoint+"?"+q.Encode(), nil)
	if err != nil {
		return dcatalog.ItemName{}, fmt.Errorf("build yahoo request: %w", err)
	}
	res, err := c.http.Do(req)
	if err != nil {
		// *url.Error の文言は appid を含む URL を持つので、ログに Client ID が載らないよう中身だけを返す。
		var ue *url.Error
		if errors.As(err, &ue) {
			err = ue.Err
		}
		return dcatalog.ItemName{}, fmt.Errorf("yahoo item search: %w", err)
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusOK {
		return dcatalog.ItemName{}, fmt.Errorf("yahoo item search: status %d", res.StatusCode)
	}
	var body searchResponse
	if err := json.NewDecoder(res.Body).Decode(&body); err != nil {
		return dcatalog.ItemName{}, fmt.Errorf("decode yahoo response: %w", err)
	}
	if len(body.Hits) == 0 {
		return dcatalog.ItemName{}, fmt.Errorf("%w: yahoo item %s", domain.ErrNotFound, j)
	}
	name, err := dcatalog.NewItemName(cleanName(body.Hits[0].Name))
	if err != nil {
		return dcatalog.ItemName{}, fmt.Errorf("%w: yahoo item %s has no usable name", domain.ErrNotFound, j)
	}
	return name, nil
}

// wait は前回の呼び出しから interval が経つまで待つ。
func (c *Client) wait(ctx context.Context) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if d := c.interval - time.Since(c.last); d > 0 {
		t := time.NewTimer(d)
		defer t.Stop()
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-t.C:
		}
	}
	c.last = time.Now()
	return nil
}

// decoration は店の出品名に付く【送料無料】や [あす楽] のような括弧の区間。
var decoration = regexp.MustCompile(`【[^】]*】|［[^］]*］|\[[^\]]*\]`)

// leadingParen は名前の先頭の丸括弧の区間。「（セール）」「(送料無料)」のような売り文句が多い。
// 名前の途中の丸括弧(「1箱（9本入）」など)は商品の情報なので残す。
var leadingParen = regexp.MustCompile(`^(?:（[^）]*）|\([^)]*\))\s*`)

// cleanName は括弧の装飾と先頭の丸括弧を取り除き、空白(全角を含む)を 1 つにまとめ、カタログ商品名の上限で切る。
func cleanName(raw string) string {
	s := strings.Join(strings.Fields(decoration.ReplaceAllString(raw, " ")), " ")
	for {
		trimmed := leadingParen.ReplaceAllString(s, "")
		if trimmed == s {
			break
		}
		s = trimmed
	}
	if r := []rune(s); len(r) > dcatalog.MaxItemNameLength {
		s = strings.TrimSpace(string(r[:dcatalog.MaxItemNameLength]))
	}
	return s
}
