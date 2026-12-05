package events

import (
	"fmt"
	"log/slog"
	"sync"

	"github.com/bright-room/mindstock/server/internal/app"
)

// MessageBus は Pod 間でイベントを運ぶメッセージ基盤。実装は infra に置く。
type MessageBus interface {
	// Publish は topic へ payload を送る。呼び出し元を長くブロックしない。
	Publish(topic string, payload []byte) error
	// Subscribe は topic を購読する。onMessage は届いたメッセージごとに、
	// onInterrupt は取りこぼしがありえるとき(接続断・再接続)に呼ばれる。
	Subscribe(topic string, onMessage func(payload []byte), onInterrupt func()) (unsubscribe func() error, err error)
}

// Topic は世帯イベントを運ぶ topic 名。世帯 ID はメッセージの中に入れる。
const Topic = "mindstock.household-events"

// Relay は app.Publisher の実装。イベントをメッセージ基盤へ送り、
// 基盤から届いたイベント(自 Pod の発行分も含む)を手元の Broker へ配る。
type Relay struct {
	bus   MessageBus
	local *Broker

	mu          sync.Mutex
	unsubscribe func() error
}

func NewRelay(bus MessageBus, local *Broker) *Relay {
	return &Relay{bus: bus, local: local}
}

// Publish はイベントを基盤へ送る。手元の購読へは直接配らない(基盤経由で 1 回だけ届く)。
// 失敗はログに残すだけで、呼び出し元には返さない。
func (r *Relay) Publish(e app.Event) {
	b, err := encode(e)
	if err != nil {
		slog.Error("encode event", "error", err)
		return
	}
	if err := r.bus.Publish(Topic, b); err != nil {
		slog.Error("publish event", "error", err)
	}
}

// Start は基盤の購読を始める。
func (r *Relay) Start() error {
	unsubscribe, err := r.bus.Subscribe(Topic, r.receive, r.local.DisconnectAll)
	if err != nil {
		return fmt.Errorf("subscribe %s: %w", Topic, err)
	}
	r.mu.Lock()
	r.unsubscribe = unsubscribe
	r.mu.Unlock()
	return nil
}

// Stop は基盤の購読をやめる。Start 前なら何もしない。
func (r *Relay) Stop() error {
	r.mu.Lock()
	unsubscribe := r.unsubscribe
	r.unsubscribe = nil
	r.mu.Unlock()
	if unsubscribe == nil {
		return nil
	}
	return unsubscribe()
}

// receive は基盤から届いたメッセージを手元の購読へ配る。壊れたものはログして捨てる。
func (r *Relay) receive(payload []byte) {
	e, err := decode(payload)
	if err != nil {
		slog.Warn("drop event", "error", err)
		return
	}
	r.local.Publish(e)
}
