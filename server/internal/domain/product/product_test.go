package product

import (
	"errors"
	"strings"
	"testing"

	"github.com/bright-room/mindstock/server/internal/domain"
	"github.com/bright-room/mindstock/server/internal/domain/barcode"
	"github.com/bright-room/mindstock/server/internal/domain/catalog"
	"github.com/bright-room/mindstock/server/internal/domain/household"
)

func mustUnit(t *testing.T, raw string) Unit {
	t.Helper()
	u, err := NewUnit(raw)
	if err != nil {
		t.Fatal(err)
	}
	return u
}

func mustMin(t *testing.T, n int32) MinimumStock {
	t.Helper()
	m, err := NewMinimumStock(n)
	if err != nil {
		t.Fatal(err)
	}
	return m
}

func mustKey(t *testing.T, raw string) ImageKey {
	t.Helper()
	k, err := NewImageKey(raw)
	if err != nil {
		t.Fatal(err)
	}
	return k
}

func TestParseID(t *testing.T) {
	id := NewID()
	got, err := ParseID(id.String())
	if err != nil || got != id {
		t.Errorf("roundtrip: %v", err)
	}
	if _, err := ParseID("x"); !errors.Is(err, domain.ErrValidation) {
		t.Errorf("got %v", err)
	}
}

func TestNewName(t *testing.T) {
	n, err := NewName("  牛乳  ")
	if err != nil || n.String() != "牛乳" {
		t.Fatalf("got %q, %v", n.String(), err)
	}
	if _, err := NewName(strings.Repeat("あ", 150)); err != nil {
		t.Errorf("150 chars: %v", err)
	}
	for _, raw := range []string{strings.Repeat("a", 151), "　 ", ""} {
		if _, err := NewName(raw); !errors.Is(err, domain.ErrValidation) {
			t.Errorf("%q: got %v", raw, err)
		}
	}
}

func TestNewUnit(t *testing.T) {
	u, err := NewUnit(" 個 ")
	if err != nil || u.String() != "個" {
		t.Fatalf("got %q, %v", u.String(), err)
	}
	for _, raw := range []string{"  ", "", strings.Repeat("a", 11)} {
		if _, err := NewUnit(raw); !errors.Is(err, domain.ErrValidation) {
			t.Errorf("%q: got %v", raw, err)
		}
	}
}

func TestNewMinimumStock(t *testing.T) {
	m, err := NewMinimumStock(0)
	if err != nil || m.Int32() != 0 {
		t.Fatalf("got %d, %v", m.Int32(), err)
	}
	if m, err := NewMinimumStock(MaxMinimumStock); err != nil || m.Int32() != MaxMinimumStock {
		t.Fatalf("got %d, %v", m.Int32(), err)
	}
	for _, n := range []int32{-1, MaxMinimumStock + 1} {
		if _, err := NewMinimumStock(n); !errors.Is(err, domain.ErrValidation) {
			t.Errorf("NewMinimumStock(%d) = %v", n, err)
		}
	}
}

func TestRestoreMinimumStock(t *testing.T) {
	// 上限を設ける前に保存された行も読める
	if m, err := RestoreMinimumStock(MaxMinimumStock + 1); err != nil || m.Int32() != MaxMinimumStock+1 {
		t.Fatalf("got %d, %v", m.Int32(), err)
	}
	if _, err := RestoreMinimumStock(-1); !errors.Is(err, domain.ErrValidation) {
		t.Errorf("got %v", err)
	}
}

func TestNewImageKey(t *testing.T) {
	valid := strings.Repeat("a1", 32)
	k, err := NewImageKey(valid)
	if err != nil || k.String() != valid {
		t.Fatalf("got %q, %v", k.String(), err)
	}
	for _, raw := range []string{valid[:63], strings.ToUpper(valid), strings.Repeat("g", 64), ""} {
		if _, err := NewImageKey(raw); !errors.Is(err, domain.ErrValidation) {
			t.Errorf("%q: got %v", raw, err)
		}
	}
}

func TestNewImageURL(t *testing.T) {
	u, err := NewImageURL("https://example.com/a.jpg")
	if err != nil || u.String() != "https://example.com/a.jpg" {
		t.Fatalf("got %q, %v", u.String(), err)
	}
	if _, err := NewImageURL(""); !errors.Is(err, domain.ErrValidation) {
		t.Errorf("got %v", err)
	}
}

func TestAdopt(t *testing.T) {
	jan, err := barcode.NewJAN("4901234567894")
	if err != nil {
		t.Fatal(err)
	}
	name, err := catalog.NewItemName("牛乳")
	if err != nil {
		t.Fatal(err)
	}
	item := catalog.Item{ID: catalog.NewItemID(), JAN: jan, Name: name}
	hid := household.NewID()

	edited, err := NewName("低脂肪乳")
	if err != nil {
		t.Fatal(err)
	}

	p := Adopt(hid, item, edited, mustUnit(t, "本"), mustMin(t, 2))

	if p.ID == (ID{}) {
		t.Error("ID is zero")
	}
	if p.HouseholdID != hid {
		t.Error("household id mismatch")
	}
	if p.Name != edited {
		t.Errorf("name = %q", p.Name.String())
	}
	if got, ok := p.Barcode.JAN(); !ok || got != jan {
		t.Errorf("jan = %v, %v", got, ok)
	}
	if got, ok := p.Origin.CatalogItemID(); !ok || got != item.ID {
		t.Errorf("origin = %v, %v", got, ok)
	}
	if _, ok := p.Image.Key(); ok {
		t.Error("image should be absent")
	}
	if p.Unit.String() != "本" || p.MinimumStock.Int32() != 2 {
		t.Error("settings mismatch")
	}
	if p.Status.IsArchived() {
		t.Error("adopted product should be active")
	}
}

func TestAddCustom(t *testing.T) {
	name, _ := NewName("手作りジャム")
	p := AddCustom(household.NewID(), name, barcode.Unlinked(), mustUnit(t, "個"), mustMin(t, 1))

	if p.ID == (ID{}) {
		t.Error("ID is zero")
	}
	if _, ok := p.Origin.CatalogItemID(); ok {
		t.Error("custom should have no catalog origin")
	}
	if p.Status.IsArchived() {
		t.Error("custom product should be active")
	}
	if p.Barcode.IsLinked() {
		t.Error("barcode should be unlinked")
	}
	if _, ok := p.Image.Key(); ok {
		t.Error("image should be absent")
	}

	jan, _ := barcode.NewJAN("4901234567894")
	q := AddCustom(household.NewID(), name, barcode.LinkedTo(jan), mustUnit(t, "個"), mustMin(t, 1))
	if !q.Barcode.IsLinked() {
		t.Error("barcode should be linked")
	}
}

func TestChangeSettings(t *testing.T) {
	name, _ := NewName("牛乳")
	p := AddCustom(household.NewID(), name, barcode.Unlinked(), mustUnit(t, "個"), mustMin(t, 1))

	renamed, _ := NewName("低脂肪乳")
	jan, err := barcode.NewJAN("4901234567894")
	if err != nil {
		t.Fatal(err)
	}
	q := p.ChangeSettings(renamed, barcode.LinkedTo(jan), mustUnit(t, "本"), mustMin(t, 5))

	if p.Name != name || p.Unit.String() != "個" || p.MinimumStock.Int32() != 1 {
		t.Error("original mutated")
	}
	if q.Name != renamed || q.Unit.String() != "本" || q.MinimumStock.Int32() != 5 {
		t.Error("new settings not applied")
	}
	if got, ok := q.Barcode.JAN(); !ok || got != jan {
		t.Errorf("jan = %v, %v", got, ok)
	}
	if q.ID != p.ID {
		t.Error("identity changed")
	}
}

// 採用した商品の JAN を変えたり外したりしても、由来(採用元のカタログ商品)は残る。
func TestChangeSettings_KeepsOrigin(t *testing.T) {
	jan, err := barcode.NewJAN("4901234567894")
	if err != nil {
		t.Fatal(err)
	}
	itemName, err := catalog.NewItemName("牛乳")
	if err != nil {
		t.Fatal(err)
	}
	item := catalog.Item{ID: catalog.NewItemID(), JAN: jan, Name: itemName}
	name, _ := NewName("牛乳")
	p := Adopt(household.NewID(), item, name, mustUnit(t, "本"), mustMin(t, 1))

	q := p.ChangeSettings(name, barcode.Unlinked(), mustUnit(t, "本"), mustMin(t, 1))

	if _, ok := q.Barcode.JAN(); ok {
		t.Error("jan should be unlinked")
	}
	if got, ok := q.Origin.CatalogItemID(); !ok || got != item.ID {
		t.Errorf("origin = %v, %v", got, ok)
	}
}

func TestChangeImageAndRemove(t *testing.T) {
	name, _ := NewName("牛乳")
	p := AddCustom(household.NewID(), name, barcode.Unlinked(), mustUnit(t, "個"), mustMin(t, 1))
	k := mustKey(t, strings.Repeat("ab", 32))

	q := p.ChangeImage(k)
	if _, ok := p.Image.Key(); ok {
		t.Error("original mutated")
	}
	if got, ok := q.Image.Key(); !ok || got != k {
		t.Errorf("image = %v, %v", got, ok)
	}

	r := q.RemoveImage()
	if _, ok := r.Image.Key(); ok {
		t.Error("image should be removed")
	}
	if _, ok := q.Image.Key(); !ok {
		t.Error("q mutated by RemoveImage")
	}
}

func TestOriginRestore(t *testing.T) {
	id := catalog.NewItemID()
	if got, ok := FromCatalog(id).CatalogItemID(); !ok || got != id {
		t.Errorf("got %v, %v", got, ok)
	}
	if _, ok := Custom().CatalogItemID(); ok {
		t.Error("custom should be absent")
	}
}

func TestParseStatus(t *testing.T) {
	for _, s := range []string{"active", "archived"} {
		got, err := ParseStatus(s)
		if err != nil || got.String() != s {
			t.Errorf("ParseStatus(%q) = %v, %v", s, got, err)
		}
	}
	for _, s := range []string{"ARCHIVED", "", "deleted"} {
		if _, err := ParseStatus(s); !errors.Is(err, domain.ErrValidation) {
			t.Errorf("ParseStatus(%q) err = %v, want ErrValidation", s, err)
		}
	}
}

func TestArchiveUnarchive(t *testing.T) {
	name, _ := NewName("手作りジャム")
	p := AddCustom(household.NewID(), name, barcode.Unlinked(), mustUnit(t, "個"), mustMin(t, 1))

	a := p.Archive()
	if !a.Status.IsArchived() {
		t.Error("Archive should archive")
	}
	if p.Status.IsArchived() {
		t.Error("original must not change")
	}
	if a.Unarchive().Status.IsArchived() {
		t.Error("Unarchive should restore")
	}
}
