package eventbus_test

import (
	"context"
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	tcnats "github.com/testcontainers/testcontainers-go/modules/nats"

	"github.com/bright-room/mindstock/server/internal/app"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	dresident "github.com/bright-room/mindstock/server/internal/domain/resident"
	"github.com/bright-room/mindstock/server/internal/events"
	"github.com/bright-room/mindstock/server/internal/infra/eventbus"
)

// compose.yml と同じ NATS イメージ。
const natsImage = "nats:2.15.3-alpine"

var (
	once    sync.Once
	url     string
	initErr error
)

// serverURL はテストバイナリで共有する NATS の URL を返す。コンテナは最初の呼び出しで 1 度だけ起動する。
func serverURL(t *testing.T) string {
	t.Helper()
	once.Do(func() {
		ctx := context.Background()
		ctr, err := tcnats.Run(ctx, natsImage)
		if err != nil {
			initErr = fmt.Errorf("start nats container: %w", err)
			return
		}
		url, initErr = ctr.ConnectionString(ctx)
	})
	if initErr != nil {
		t.Fatalf("eventbus: %v", initErr)
	}
	return url
}

func open(t *testing.T) eventbus.Conn {
	t.Helper()
	c, err := eventbus.Open(serverURL(t))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(func() { _ = c.Close() })
	return c
}

func TestOpen_UnsupportedScheme(t *testing.T) {
	if _, err := eventbus.Open("kafka://localhost:9092"); err == nil {
		t.Fatal("未対応のスキームでエラーにならない")
	}
}

func TestNATS_PublishSubscribe(t *testing.T) {
	a, b := open(t), open(t)
	topic := "test." + uuid.NewString()
	got := make(chan []byte, 1)
	unsubscribe, err := a.Subscribe(topic, func(p []byte) { got <- p }, func() {})
	if err != nil {
		t.Fatalf("Subscribe: %v", err)
	}
	t.Cleanup(func() { _ = unsubscribe() })

	if err := b.Publish(topic, []byte("hello")); err != nil {
		t.Fatalf("Publish: %v", err)
	}

	select {
	case p := <-got:
		if string(p) != "hello" {
			t.Fatalf("payload = %q", p)
		}
	case <-time.After(time.Second):
		t.Fatal("別の接続から送ったメッセージが届かない")
	}
}

// pod は 1 Pod 分の Broker + Relay。
func pod(t *testing.T) (*events.Broker, *events.Relay) {
	t.Helper()
	c := open(t)
	b := events.NewBroker()
	r := events.NewRelay(c, b)
	if err := r.Start(); err != nil {
		t.Fatalf("Start: %v", err)
	}
	t.Cleanup(func() { _ = r.Stop() })
	return b, r
}

func TestNATS_CrossInstanceDelivery(t *testing.T) {
	brokerA, _ := pod(t)
	_, relayB := pod(t)
	h := dhousehold.ID(uuid.New())
	r1, r2 := dresident.ID(uuid.New()), dresident.ID(uuid.New())
	s1 := brokerA.Subscribe(h, r1)
	s2 := brokerA.Subscribe(h, r2)

	relayB.Publish(app.MembershipRevoked{Household: h, Resident: r1})

	select {
	case <-s1.Events():
	case <-time.After(2 * time.Second):
		t.Fatal("r1 に MembershipRevoked が届かない")
	}
	select {
	case <-s1.Done():
	case <-time.After(time.Second):
		t.Fatal("r1 の購読が閉じない")
	}

	relayB.Publish(app.StockChanged{Household: h})
	select {
	case e := <-s2.Events():
		if _, ok := e.(app.StockChanged); !ok {
			t.Fatalf("r2 に StockChanged より先に %#v が届いた", e)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("r2 に StockChanged が届かない")
	}
}
