package events_test

import (
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/bright-room/mindstock/server/internal/app"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dresident "github.com/bright-room/mindstock/server/internal/domain/resident"
	"github.com/bright-room/mindstock/server/internal/events"
)

func hid() dhousehold.ID { return dhousehold.ID(uuid.New()) }
func rid() dresident.ID  { return dresident.ID(uuid.New()) }

func closed(s *events.Subscription) bool {
	select {
	case <-s.Done():
		return true
	default:
		return false
	}
}

func TestBroker_DeliversToSameHouseholdOnly(t *testing.T) {
	b := events.NewBroker()
	a, other := hid(), hid()
	sa := b.Subscribe(a, rid())
	sb := b.Subscribe(other, rid())

	b.Publish(app.StockChanged{Household: a})

	select {
	case e := <-sa.Events():
		if e.HouseholdID() != a {
			t.Fatalf("世帯が違う: %v", e)
		}
	case <-time.After(time.Second):
		t.Fatal("A が受け取れない")
	}
	select {
	case e := <-sb.Events():
		t.Fatalf("B が受け取ってしまった: %v", e)
	default:
	}
}

func TestBroker_RevokedClosesOnlyTarget(t *testing.T) {
	b := events.NewBroker()
	a := hid()
	r1, r2 := rid(), rid()
	s1 := b.Subscribe(a, r1)
	s2 := b.Subscribe(a, r2)

	b.Publish(app.MembershipRevoked{Household: a, Resident: r1})

	select {
	case <-s1.Events():
	case <-time.After(time.Second):
		t.Fatal("r1 が受け取れない")
	}
	if !closed(s1) {
		t.Fatal("r1 の購読が閉じていない")
	}
	select {
	case e := <-s2.Events():
		t.Fatalf("r2 が受け取ってしまった: %v", e)
	default:
	}
	if closed(s2) {
		t.Fatal("r2 の購読が閉じている")
	}

	b.Publish(app.StockChanged{Household: a})
	select {
	case <-s2.Events():
	case <-time.After(time.Second):
		t.Fatal("r2 が StockChanged を受け取れない")
	}
}

func TestBroker_FullBufferClosesSubscription(t *testing.T) {
	b := events.NewBroker()
	a := hid()
	s := b.Subscribe(a, rid())

	finished := make(chan struct{})
	go func() {
		for range 17 {
			b.Publish(app.StockChanged{Household: a})
		}
		close(finished)
	}()
	select {
	case <-finished:
	case <-time.After(time.Second):
		t.Fatal("publish がブロックした")
	}
	if !closed(s) {
		t.Fatal("バッファ溢れで購読が閉じていない")
	}
}

func TestBroker_ShutdownClosesAll(t *testing.T) {
	b := events.NewBroker()
	s1 := b.Subscribe(hid(), rid())
	s2 := b.Subscribe(hid(), rid())

	b.Shutdown()

	if !closed(s1) || !closed(s2) {
		t.Fatal("Shutdown で閉じていない")
	}
	if !closed(b.Subscribe(hid(), rid())) {
		t.Fatal("Shutdown 後の Subscribe が閉じていない")
	}
}

func TestBroker_CloseUnsubscribes(t *testing.T) {
	b := events.NewBroker()
	a := hid()
	s := b.Subscribe(a, rid())

	s.Close()
	b.Publish(app.StockChanged{Household: a})
	s.Close()

	if !closed(s) {
		t.Fatal("Close 後に Done が閉じていない")
	}
}

func TestBroker_DisconnectAllKeepsAccepting(t *testing.T) {
	b := events.NewBroker()
	a := hid()
	before := b.Subscribe(a, rid())

	b.DisconnectAll()

	if !closed(before) {
		t.Fatal("既存の購読が閉じていない")
	}
	after := b.Subscribe(a, rid())
	if closed(after) {
		t.Fatal("DisconnectAll の後の購読が閉じている")
	}
	b.Publish(app.HouseholdChanged{Household: a})
	select {
	case <-after.Events():
	case <-time.After(time.Second):
		t.Fatal("DisconnectAll の後の購読に届かない")
	}
}
