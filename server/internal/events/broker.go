// Package events は世帯ごとのプロセス内 pub/sub ブローカーを提供する。
package events

import (
	"sync"

	"github.com/bright-room/mindstock/server/internal/app"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dresident "github.com/bright-room/mindstock/server/internal/domain/resident"
)

// bufferSize は購読ごとの未読イベントの上限。超えたら購読を閉じる。
const bufferSize = 16

// Broker は世帯 ID ごとに購読を管理し、イベントを配る。
type Broker struct {
	mu     sync.Mutex
	subs   map[dhousehold.ID]map[*Subscription]struct{}
	closed bool
}

func NewBroker() *Broker {
	return &Broker{subs: map[dhousehold.ID]map[*Subscription]struct{}{}}
}

// Subscription は 1 つの購読。
type Subscription struct {
	broker    *Broker
	household dhousehold.ID
	resident  dresident.ID
	ch        chan app.Event
	done      chan struct{}
	once      sync.Once
}

// Events は受信用チャネルを返す。このチャネルは close されない。閉じたことは Done で伝える。
func (s *Subscription) Events() <-chan app.Event { return s.ch }

// Done は購読が閉じられたら close される。
func (s *Subscription) Done() <-chan struct{} { return s.done }

// Close は購読を解除して閉じる。何度呼んでもよい。
func (s *Subscription) Close() {
	s.broker.mu.Lock()
	defer s.broker.mu.Unlock()
	s.broker.removeLocked(s)
}

// removeLocked は mu を持った状態で購読を外して閉じる。
func (b *Broker) removeLocked(s *Subscription) {
	if set, ok := b.subs[s.household]; ok {
		delete(set, s)
		if len(set) == 0 {
			delete(b.subs, s.household)
		}
	}
	s.once.Do(func() { close(s.done) })
}

// Subscribe は世帯 hid の購読を開始する。Shutdown 後は閉じた購読を返す。
func (b *Broker) Subscribe(hid dhousehold.ID, rid dresident.ID) *Subscription {
	s := &Subscription{
		broker:    b,
		household: hid,
		resident:  rid,
		ch:        make(chan app.Event, bufferSize),
		done:      make(chan struct{}),
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.closed {
		s.once.Do(func() { close(s.done) })
		return s
	}
	set, ok := b.subs[hid]
	if !ok {
		set = map[*Subscription]struct{}{}
		b.subs[hid] = set
	}
	set[s] = struct{}{}
	return s
}

// Publish はイベントの世帯の購読へ配る。ブロックしない。
// バッファが溢れた購読は閉じる(クライアントは再接続して取り直す)。
// MembershipRevoked は該当居住者の購読にだけ届け、届けたあとその購読を閉じる。
func (b *Broker) Publish(e app.Event) {
	b.mu.Lock()
	defer b.mu.Unlock()
	revoked, isRevoked := e.(app.MembershipRevoked)
	for s := range b.subs[e.HouseholdID()] {
		if isRevoked && s.resident != revoked.Resident {
			continue
		}
		select {
		case s.ch <- e:
			if isRevoked {
				b.removeLocked(s)
			}
		default:
			b.removeLocked(s)
		}
	}
}

// Shutdown は全購読を閉じる。以後の Subscribe は閉じた購読を返す。
func (b *Broker) Shutdown() {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.closed = true
	b.closeAllLocked()
}

// DisconnectAll は今ある購読を全部閉じる。Shutdown と違い、以後の Subscribe は受け付ける。
// メッセージ基盤の断などでイベントを取りこぼした可能性があるとき、クライアントに再接続させて取り直させる。
func (b *Broker) DisconnectAll() {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.closeAllLocked()
}

// closeAllLocked は mu を持った状態で全購読を閉じる。
func (b *Broker) closeAllLocked() {
	for _, set := range b.subs {
		for s := range set {
			s.once.Do(func() { close(s.done) })
		}
	}
	b.subs = map[dhousehold.ID]map[*Subscription]struct{}{}
}
