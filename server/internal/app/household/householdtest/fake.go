// Package householdtest は世帯ユースケースと HTTP のテストで共有するインメモリのフェイクを提供する。
package householdtest

import (
	"context"
	"fmt"
	"slices"
	"sync"
	"time"

	"github.com/bright-room/mindstock/server/internal/domain"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dresident "github.com/bright-room/mindstock/server/internal/domain/resident"
)

// Households は app/household.Repository のインメモリ実装。
// 呼び出し側のスライスと状態を共有しないよう、保存・返却の両方でメンバーをコピーする。
type Households struct {
	order []dhousehold.ID // 作成順
	byID  map[dhousehold.ID]dhousehold.Household
}

func NewHouseholds() *Households {
	return &Households{byID: map[dhousehold.ID]dhousehold.Household{}}
}

func cloneHousehold(h dhousehold.Household) dhousehold.Household {
	h.Members = slices.Clone(h.Members)
	return h
}

func (f *Households) FindByID(_ context.Context, id dhousehold.ID) (dhousehold.Household, error) {
	h, ok := f.byID[id]
	if !ok {
		return dhousehold.Household{}, fmt.Errorf("household %s: %w", id, domain.ErrNotFound)
	}
	return cloneHousehold(h), nil
}

func (f *Households) FindByIDForUpdate(ctx context.Context, id dhousehold.ID) (dhousehold.Household, error) {
	return f.FindByID(ctx, id)
}

func (f *Households) FindByIDForShare(ctx context.Context, id dhousehold.ID) (dhousehold.Household, error) {
	return f.FindByID(ctx, id)
}

func (f *Households) ListByMember(_ context.Context, rid dresident.ID) ([]dhousehold.Household, error) {
	out := []dhousehold.Household{}
	for _, id := range f.order {
		h := f.byID[id]
		if h.RequireMember(rid) == nil {
			out = append(out, cloneHousehold(h))
		}
	}
	return out, nil
}

func (f *Households) Create(_ context.Context, h dhousehold.Household) error {
	if _, ok := f.byID[h.ID]; ok {
		return fmt.Errorf("household %s: %w", h.ID, domain.ErrConflict)
	}
	f.order = append(f.order, h.ID)
	f.byID[h.ID] = cloneHousehold(h)
	return nil
}

func (f *Households) Save(_ context.Context, h dhousehold.Household) error {
	if _, ok := f.byID[h.ID]; !ok {
		return fmt.Errorf("household %s: %w", h.ID, domain.ErrNotFound)
	}
	f.byID[h.ID] = cloneHousehold(h)
	return nil
}

// Invitations は app/household.InvitationRepository のインメモリ実装。
type Invitations struct {
	list    []dhousehold.Invitation // 発行順
	collide int
}

func NewInvitations() *Invitations {
	return &Invitations{}
}

// CollideNext は次の n 回の Create を、保存せずに ErrConflict で失敗させる。
func (f *Invitations) CollideNext(n int) {
	f.collide = n
}

func (f *Invitations) index(c dhousehold.Code) int {
	return slices.IndexFunc(f.list, func(i dhousehold.Invitation) bool { return i.Code == c })
}

func (f *Invitations) Create(_ context.Context, inv dhousehold.Invitation) error {
	if f.collide > 0 {
		f.collide--
		return fmt.Errorf("invitation code %s: %w", inv.Code, domain.ErrConflict)
	}
	if f.index(inv.Code) >= 0 {
		return fmt.Errorf("invitation code %s: %w", inv.Code, domain.ErrConflict)
	}
	f.list = append(f.list, inv)
	return nil
}

func (f *Invitations) FindByCode(_ context.Context, c dhousehold.Code) (dhousehold.Invitation, error) {
	i := f.index(c)
	if i < 0 {
		return dhousehold.Invitation{}, fmt.Errorf("invitation code %s: %w", c, domain.ErrNotFound)
	}
	return f.list[i], nil
}

func (f *Invitations) ListUsable(_ context.Context, hid dhousehold.ID) ([]dhousehold.Invitation, error) {
	out := []dhousehold.Invitation{}
	for _, inv := range f.list {
		if inv.HouseholdID == hid && inv.RequireUsable() == nil {
			out = append(out, inv)
		}
	}
	return out, nil
}

func (f *Invitations) Save(_ context.Context, inv dhousehold.Invitation) error {
	i := f.index(inv.Code)
	if i < 0 {
		return fmt.Errorf("invitation code %s: %w", inv.Code, domain.ErrNotFound)
	}
	f.list[i] = inv
	return nil
}

// Len は保存されている招待の件数(失効済みを含む)を返す。
func (f *Invitations) Len() int {
	return len(f.list)
}

// Attempts は app/household.AttemptRepository のインメモリ実装。
type Attempts struct {
	mu       sync.Mutex
	failures map[dresident.ID][]time.Time
}

func NewAttempts() *Attempts {
	return &Attempts{failures: map[dresident.ID][]time.Time{}}
}

func (f *Attempts) CountFailuresSince(_ context.Context, rid dresident.ID, since time.Time) (dhousehold.FailedAttempts, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	n := 0
	for _, at := range f.failures[rid] {
		if at.After(since) {
			n++
		}
	}
	return dhousehold.NewFailedAttempts(n)
}

func (f *Attempts) RecordFailure(_ context.Context, rid dresident.ID, at time.Time) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.failures[rid] = append(f.failures[rid], at)
	return nil
}

// Recorded は rid について記録された失敗の件数(期間外を含む)を返す。
func (f *Attempts) Recorded(rid dresident.ID) int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.failures[rid])
}
