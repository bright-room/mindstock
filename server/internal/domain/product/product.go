// Package product は商品集約(名前・単位・最低在庫・画像)のドメインモデル。
package product

import (
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/barcode"
	"github.com/bright-room/mindstock/server/internal/domain/catalog"
	"github.com/bright-room/mindstock/server/internal/domain/household"
)

const (
	maxNameLength = 150
	maxUnitLength = 10
)

type ID uuid.UUID

func NewID() ID {
	return ID(uuid.Must(uuid.NewV7()))
}

func ParseID(s string) (ID, error) {
	u, err := uuid.Parse(s)
	if err != nil {
		return ID{}, fmt.Errorf("%w: invalid product id %q", domain.ErrValidation, s)
	}
	return ID(u), nil
}

func (id ID) String() string {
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

// Name は商品名。trim 後 1〜150 文字(rune 数)。
type Name struct {
	v string
}

func NewName(raw string) (Name, error) {
	v, err := trimmed(raw, "product name", maxNameLength)
	if err != nil {
		return Name{}, err
	}
	return Name{v: v}, nil
}

func (n Name) String() string {
	return n.v
}

// Unit は数量の単位。trim 後 1〜10 文字(rune 数)。
type Unit struct {
	v string
}

func NewUnit(raw string) (Unit, error) {
	v, err := trimmed(raw, "unit", maxUnitLength)
	if err != nil {
		return Unit{}, err
	}
	return Unit{v: v}, nil
}

func (u Unit) String() string {
	return u.v
}

// MaxMinimumStock は最低在庫数の上限。在庫数の上限(stock.MaxQuantity)と揃える。
const MaxMinimumStock int32 = 999_999

// MinimumStock は最低在庫数。0 以上 MaxMinimumStock 以下。
type MinimumStock struct {
	v int32
}

func NewMinimumStock(n int32) (MinimumStock, error) {
	if n < 0 {
		return MinimumStock{}, fmt.Errorf("%w: minimum stock must be 0 or more", domain.ErrValidation)
	}
	if n > MaxMinimumStock {
		return MinimumStock{}, fmt.Errorf("%w: minimum stock must be %d or less", domain.ErrValidation, MaxMinimumStock)
	}
	return MinimumStock{v: n}, nil
}

// RestoreMinimumStock は保存済みの最低在庫数を戻す。上限を設ける前に保存された行も読めるよう、下限だけを確かめる。
func RestoreMinimumStock(n int32) (MinimumStock, error) {
	if n < 0 {
		return MinimumStock{}, fmt.Errorf("%w: minimum stock must be 0 or more", domain.ErrValidation)
	}
	return MinimumStock{v: n}, nil
}

func (m MinimumStock) Int32() int32 {
	return m.v
}

// Origin は商品の由来。カタログから採用したか、独自に追加したか。
type Origin struct {
	item        catalog.ItemID
	fromCatalog bool
}

func FromCatalog(id catalog.ItemID) Origin {
	return Origin{item: id, fromCatalog: true}
}

// Custom は独自追加の由来を返す。DB から採用元なしの行を復元するときにも使う。
func Custom() Origin {
	return Origin{}
}

// CatalogItemID はカタログから採用したときだけ ok が true になる。
func (o Origin) CatalogItemID() (catalog.ItemID, bool) {
	return o.item, o.fromCatalog
}

// Status は商品の状態。採用中かアーカイブ済みか。
type Status string

const (
	StatusActive   Status = "active"
	StatusArchived Status = "archived"
)

func ParseStatus(s string) (Status, error) {
	switch Status(s) {
	case StatusActive, StatusArchived:
		return Status(s), nil
	}
	return "", fmt.Errorf("%w: unknown product status %q", domain.ErrValidation, s)
}

func (s Status) String() string { return string(s) }

func (s Status) IsArchived() bool { return s == StatusArchived }

// Product は世帯が管理する商品。
type Product struct {
	ID           ID
	HouseholdID  household.ID
	Name         Name
	Barcode      barcode.Barcode
	Origin       Origin
	Unit         Unit
	MinimumStock MinimumStock
	Image        Image
	Status       Status
}

// Adopt はカタログ商品を世帯の商品として採用する。名前は採用時に利用者が決める(初期値はカタログ商品名)。
func Adopt(hid household.ID, item catalog.Item, name Name, unit Unit, minimum MinimumStock) Product {
	return Product{
		ID:           NewID(),
		HouseholdID:  hid,
		Name:         name,
		Barcode:      barcode.LinkedTo(item.JAN),
		Origin:       FromCatalog(item.ID),
		Unit:         unit,
		MinimumStock: minimum,
		Image:        NoImage(),
		Status:       StatusActive,
	}
}

// AddCustom はカタログに依らず独自の商品を追加する。
func AddCustom(hid household.ID, name Name, bc barcode.Barcode, unit Unit, minimum MinimumStock) Product {
	return Product{
		ID:           NewID(),
		HouseholdID:  hid,
		Name:         name,
		Barcode:      bc,
		Origin:       Custom(),
		Unit:         unit,
		MinimumStock: minimum,
		Image:        NoImage(),
		Status:       StatusActive,
	}
}

// ChangeSettings は名前・JAN・単位・最低在庫を変える。JAN を変えても由来(採用元のカタログ商品)は残す。
func (p Product) ChangeSettings(name Name, bc barcode.Barcode, unit Unit, minimum MinimumStock) Product {
	p.Name = name
	p.Barcode = bc
	p.Unit = unit
	p.MinimumStock = minimum
	return p
}

func (p Product) ChangeImage(k ImageKey) Product {
	p.Image = StoredAt(k)
	return p
}

func (p Product) RemoveImage() Product {
	p.Image = NoImage()
	return p
}

// Archive は状態だけをアーカイブ済みにする。在庫の条件は見ない(呼ぶのは stock.Stock だけ)。
func (p Product) Archive() Product {
	p.Status = StatusArchived
	return p
}

// Unarchive は状態だけを採用中に戻す。
func (p Product) Unarchive() Product {
	p.Status = StatusActive
	return p
}
