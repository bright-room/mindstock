// Package apptest はユースケースのテストで共有するフェイクを提供する。
package apptest

import (
	"sync"

	"github.com/bright-room/mindstock/server/internal/app"
)

// Recorder は app.Publisher のテスト用実装で、発行されたイベントを記録する。ゴルーチン安全。
type Recorder struct {
	mu     sync.Mutex
	events []app.Event
}

func (r *Recorder) Publish(e app.Event) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.events = append(r.events, e)
}

// Events は記録したイベントのコピーを発行順に返す。
func (r *Recorder) Events() []app.Event {
	r.mu.Lock()
	defer r.mu.Unlock()
	return append([]app.Event(nil), r.events...)
}

// Reset は記録したイベントを捨てる。
func (r *Recorder) Reset() {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.events = nil
}
