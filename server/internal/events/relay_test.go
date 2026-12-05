package events_test

import (
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/bright-room/mindstock/server/internal/app"
	"github.com/bright-room/mindstock/server/internal/events"
)

// fakeBus はメモリ上のメッセージ基盤。Publish は購読があれば同じ goroutine で届ける。
type fakeBus struct {
	mu          sync.Mutex
	published   [][]byte
	onMessage   func([]byte)
	onInterrupt func()
	publishErr  error
}

func (f *fakeBus) Publish(topic string, payload []byte) error {
	f.mu.Lock()
	f.published = append(f.published, payload)
	on, err := f.onMessage, f.publishErr
	f.mu.Unlock()
	if err != nil {
		return err
	}
	if on != nil {
		on(payload)
	}
	return nil
}

func (f *fakeBus) Subscribe(topic string, onMessage func([]byte), onInterrupt func()) (func() error, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.onMessage, f.onInterrupt = onMessage, onInterrupt
	return func() error {
		f.mu.Lock()
		defer f.mu.Unlock()
		f.onMessage, f.onInterrupt = nil, nil
		return nil
	}, nil
}

func (f *fakeBus) deliverRaw(b []byte) {
	f.mu.Lock()
	on := f.onMessage
	f.mu.Unlock()
	on(b)
}

func (f *fakeBus) interrupt() {
	f.mu.Lock()
	on := f.onInterrupt
	f.mu.Unlock()
	on()
}

func (f *fakeBus) count() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.published)
}

func received(t *testing.T, s *events.Subscription) app.Event {
	t.Helper()
	select {
	case e := <-s.Events():
		return e
	case <-time.After(time.Second):
		t.Fatal("イベントが届かない")
		return nil
	}
}

func nothing(t *testing.T, s *events.Subscription) {
	t.Helper()
	select {
	case e := <-s.Events():
		t.Fatalf("届いてはいけないイベントが届いた: %v", e)
	default:
	}
}

func startedRelay(t *testing.T) (*fakeBus, *events.Broker, *events.Relay) {
	t.Helper()
	bus := &fakeBus{}
	b := events.NewBroker()
	r := events.NewRelay(bus, b)
	if err := r.Start(); err != nil {
		t.Fatalf("Start: %v", err)
	}
	t.Cleanup(func() { _ = r.Stop() })
	return bus, b, r
}

func TestRelay_DeliversThroughBus(t *testing.T) {
	_, b, r := startedRelay(t)
	a := hid()
	s := b.Subscribe(a, rid())

	want := app.StockChanged{Household: a}
	r.Publish(want)

	if got := received(t, s); got != want {
		t.Fatalf("got %#v, want %#v", got, want)
	}
}

func TestRelay_PublishGoesThroughBusOnly(t *testing.T) {
	bus := &fakeBus{}
	b := events.NewBroker()
	r := events.NewRelay(bus, b)
	a := hid()
	s := b.Subscribe(a, rid())

	r.Publish(app.HouseholdChanged{Household: a})

	nothing(t, s)
	if bus.count() != 1 {
		t.Fatalf("基盤へ送られた数 = %d, want 1", bus.count())
	}
}

func TestRelay_IgnoresBrokenMessage(t *testing.T) {
	bus, b, r := startedRelay(t)
	a := hid()
	s := b.Subscribe(a, rid())

	bus.deliverRaw([]byte("{"))
	if closed(s) {
		t.Fatal("壊れたメッセージで購読が閉じた")
	}
	r.Publish(app.HouseholdChanged{Household: a})
	received(t, s)
}

func TestRelay_InterruptClosesLocalSubscriptions(t *testing.T) {
	bus, b, r := startedRelay(t)
	a := hid()
	before := b.Subscribe(a, rid())

	bus.interrupt()

	if !closed(before) {
		t.Fatal("基盤の断で既存の購読が閉じていない")
	}
	after := b.Subscribe(a, rid())
	r.Publish(app.HouseholdChanged{Household: a})
	received(t, after)
}

func TestRelay_PublishErrorDoesNotPanic(t *testing.T) {
	bus, b, r := startedRelay(t)
	bus.publishErr = errors.New("down")
	s := b.Subscribe(hid(), rid())

	r.Publish(app.HouseholdChanged{Household: hid()})

	nothing(t, s)
}
