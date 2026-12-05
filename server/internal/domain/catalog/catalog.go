// Package catalog は商品カタログの品目を表すドメインモデル。
package catalog

import (
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/barcode"
)

const (
	MaxItemNameLength = 150 // カタログ商品名の上限(rune 数)。外部から取り込む名前もこれに収める。
	maxQueryLength    = 60
	maxLimit          = 100
	defaultLimit      = 20
)

type ItemID uuid.UUID

func NewItemID() ItemID {
	return ItemID(uuid.Must(uuid.NewV7()))
}

func ParseItemID(s string) (ItemID, error) {
	u, err := uuid.Parse(s)
	if err != nil {
		return ItemID{}, fmt.Errorf("%w: invalid catalog item id %q", domain.ErrValidation, s)
	}
	return ItemID(u), nil
}

func (id ItemID) String() string {
	return uuid.UUID(id).String()
}

func trimmed(raw, label string, maxLen int) (string, error) {
	v := strings.TrimSpace(raw)
	n := utf8.RuneCountInString(v)
	if n < 1 || n > maxLen {
		return "", fmt.Errorf("%w: %s must be 1-%d characters", domain.ErrValidation, label, maxLen)
	}
	return v, nil
}

// ItemName はカタログ商品名。trim 後 1〜150 文字(rune 数)。
type ItemName struct {
	v string
}

func NewItemName(raw string) (ItemName, error) {
	v, err := trimmed(raw, "catalog item name", MaxItemNameLength)
	if err != nil {
		return ItemName{}, err
	}
	return ItemName{v: v}, nil
}

func (n ItemName) String() string {
	return n.v
}

// Item は JAN で引けるカタログ上の商品。
type Item struct {
	ID   ItemID
	JAN  barcode.JAN
	Name ItemName
}

// Query はカタログ検索語。trim 後 1〜60 文字(rune 数)。
type Query struct {
	v string
}

func NewQuery(raw string) (Query, error) {
	v, err := trimmed(raw, "search query", maxQueryLength)
	if err != nil {
		return Query{}, err
	}
	return Query{v: v}, nil
}

func (q Query) String() string {
	return q.v
}

// SearchLimit は検索結果の件数上限。1〜100。
type SearchLimit struct {
	v int
}

func NewSearchLimit(n int) (SearchLimit, error) {
	if n < 1 || n > maxLimit {
		return SearchLimit{}, fmt.Errorf("%w: search limit must be 1-%d", domain.ErrValidation, maxLimit)
	}
	return SearchLimit{v: n}, nil
}

func DefaultSearchLimit() SearchLimit {
	return SearchLimit{v: defaultLimit}
}

func (l SearchLimit) Int() int {
	return l.v
}
