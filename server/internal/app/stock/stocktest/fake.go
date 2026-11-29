// Package stocktest は在庫ユースケースと HTTP のテストで共有するインメモリのフェイクを提供する。
package stocktest

import (
	"context"
	"fmt"
	"sync"

	appresident "github.com/bright-room/mindstock/server/internal/app/resident"
	appstock "github.com/bright-room/mindstock/server/internal/app/stock"
	"github.com/bright-room/mindstock/server/internal/domain"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dproduct "github.com/bright-room/mindstock/server/internal/domain/product"
	dresident "github.com/bright-room/mindstock/server/internal/domain/resident"
	dstock "github.com/bright-room/mindstock/server/internal/domain/stock"
)

var (
	_ appstock.MovementRepository = (*Movements)(nil)
	_ appresident.Repository      = (*Residents)(nil)
	_ appstock.WantedRepository   = (*Wanted)(nil)
)

// Wanted は app/stock.WantedRepository のインメモリ実装。
// 商品の世帯は Add で教える(本物は products 表が持つ)。
type Wanted struct {
	mu        sync.Mutex
	household map[dproduct.ID]dhousehold.ID
	wanted    map[dproduct.ID]bool
}

func NewWanted() *Wanted {
	return &Wanted{household: map[dproduct.ID]dhousehold.ID{}, wanted: map[dproduct.ID]bool{}}
}

// Add は商品が世帯に存在することを登録する。
func (f *Wanted) Add(hid dhousehold.ID, pid dproduct.ID) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.household[pid] = hid
}

func (f *Wanted) ListWanted(_ context.Context, hid dhousehold.ID) (map[dproduct.ID]dstock.Wanted, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	out := map[dproduct.ID]dstock.Wanted{}
	for pid, on := range f.wanted {
		if on && f.household[pid] == hid {
			out[pid] = dstock.WantedOf(true)
		}
	}
	return out, nil
}

func (f *Wanted) Set(_ context.Context, pid dproduct.ID, w dstock.Wanted) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if _, ok := f.household[pid]; !ok {
		// 希望を外すだけなら冪等な no-op(補充・アーカイブのたびに Add しなくて済む)。
		if !w.IsWanted() {
			return nil
		}
		return fmt.Errorf("%w: product", domain.ErrNotFound)
	}
	f.wanted[pid] = w.IsWanted()
	return nil
}

// Movements は app/stock.MovementRepository のインメモリ実装。
// ID は商品をまたいで 1 から追記順に採番する。
type Movements struct {
	mu      sync.Mutex
	last    int64
	product map[dstock.MovementID]dproduct.ID
	byPID   map[dproduct.ID][]dstock.Movement
}

func NewMovements() *Movements {
	return &Movements{product: map[dstock.MovementID]dproduct.ID{}, byPID: map[dproduct.ID][]dstock.Movement{}}
}

func (f *Movements) ListByProduct(_ context.Context, pid dproduct.ID) (dstock.Movements, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return dstock.MovementsOf(f.byPID[pid]), nil
}

func (f *Movements) ListByProducts(_ context.Context, pids []dproduct.ID) (map[dproduct.ID]dstock.Movements, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	out := map[dproduct.ID]dstock.Movements{}
	for _, pid := range pids {
		if list, ok := f.byPID[pid]; ok {
			out[pid] = dstock.MovementsOf(list)
		}
	}
	return out, nil
}

func (f *Movements) ProductOf(_ context.Context, mid dstock.MovementID) (dproduct.ID, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	pid, ok := f.product[mid]
	if !ok {
		return dproduct.ID{}, fmt.Errorf("%w: movement", domain.ErrNotFound)
	}
	return pid, nil
}

func (f *Movements) Append(_ context.Context, pid dproduct.ID, m dstock.Movement) (dstock.MovementID, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	id, err := dstock.NewMovementID(f.last + 1)
	if err != nil {
		return dstock.MovementID{}, err
	}
	target, reason, _ := m.Correction()
	stored, err := dstock.RestoreMovement(id, m.Kind(), m.Quantity(), m.OccurredAt(), m.Actor(), m.Note(), target, reason)
	if err != nil {
		return dstock.MovementID{}, err
	}
	f.last++
	f.product[id] = pid
	f.byPID[pid] = append(f.byPID[pid], stored)
	return id, nil
}

// Residents は app/resident.Repository のインメモリ実装。
type Residents struct {
	mu   sync.Mutex
	byID map[dresident.ID]dresident.Resident
}

func NewResidents(rs ...dresident.Resident) *Residents {
	f := &Residents{byID: map[dresident.ID]dresident.Resident{}}
	for _, r := range rs {
		f.byID[r.ID] = r
	}
	return f
}

// Delete は居住者を消す(データ破損の模擬)。
func (f *Residents) Delete(id dresident.ID) {
	f.mu.Lock()
	defer f.mu.Unlock()
	delete(f.byID, id)
}

func (f *Residents) FindBySubject(_ context.Context, s dresident.AuthSubject) (dresident.Resident, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, r := range f.byID {
		if r.Subject == s {
			return r, nil
		}
	}
	return dresident.Resident{}, fmt.Errorf("subject %s: %w", s, domain.ErrNotFound)
}

func (f *Residents) FindByID(_ context.Context, id dresident.ID) (dresident.Resident, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	r, ok := f.byID[id]
	if !ok {
		return dresident.Resident{}, fmt.Errorf("id %s: %w", id, domain.ErrNotFound)
	}
	return r, nil
}

func (f *Residents) ListByIDs(_ context.Context, ids []dresident.ID) ([]dresident.Resident, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	out := []dresident.Resident{}
	seen := map[dresident.ID]bool{}
	for _, id := range ids {
		if seen[id] {
			continue
		}
		seen[id] = true
		r, ok := f.byID[id]
		if !ok {
			return nil, fmt.Errorf("id %s: %w", id, domain.ErrNotFound)
		}
		out = append(out, r)
	}
	return out, nil
}

func (f *Residents) Create(_ context.Context, r dresident.Resident) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if _, ok := f.byID[r.ID]; ok {
		return fmt.Errorf("id %s: %w", r.ID, domain.ErrConflict)
	}
	f.byID[r.ID] = r
	return nil
}

func (f *Residents) Save(_ context.Context, r dresident.Resident) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if _, ok := f.byID[r.ID]; !ok {
		return fmt.Errorf("id %s: %w", r.ID, domain.ErrNotFound)
	}
	f.byID[r.ID] = r
	return nil
}
