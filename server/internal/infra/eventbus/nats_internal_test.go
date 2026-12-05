package eventbus

import (
	"context"
	"testing"
	"time"

	tcnats "github.com/testcontainers/testcontainers-go/modules/nats"
)

func openTestNATS(t *testing.T) *natsConn {
	t.Helper()
	ctx := context.Background()
	ctr, err := tcnats.Run(ctx, "nats:2.15.3-alpine")
	if err != nil {
		t.Fatalf("start nats container: %v", err)
	}
	url, err := ctr.ConnectionString(ctx)
	if err != nil {
		t.Fatalf("connection string: %v", err)
	}
	c, err := openNATS(url)
	if err != nil {
		t.Fatalf("openNATS: %v", err)
	}
	return c
}

// Close は未送信分を送り切り、接続を閉じ終えてから返る。
// 返る前にプロセスが終わると、停止直前に発行したイベントが他の Pod に届かないため。
func TestNATS_CloseWaitsUntilClosed(t *testing.T) {
	c := openTestNATS(t)
	if err := c.Publish("test.close", []byte("last")); err != nil {
		t.Fatalf("Publish: %v", err)
	}

	if err := c.Close(); err != nil {
		t.Fatalf("Close: %v", err)
	}

	if !c.nc.IsClosed() {
		t.Fatal("Close が返った時点で接続が閉じ終わっていない")
	}
}

// 停止時は HTTP の Shutdown の後始末(購読の解除)と接続の Close が前後しうる。
// 接続が drain を始めた後や閉じた後の解除は、drain が購読ごと片付けるので失敗にしない。
func TestNATS_UnsubscribeAfterCloseStartedSucceeds(t *testing.T) {
	c := openTestNATS(t)
	unsubscribe, err := c.Subscribe("test.unsubscribe", func([]byte) {}, func() {})
	if err != nil {
		t.Fatalf("Subscribe: %v", err)
	}
	unsubscribeClosed, err := c.Subscribe("test.unsubscribe.closed", func([]byte) {}, func() {})
	if err != nil {
		t.Fatalf("Subscribe: %v", err)
	}

	if err := c.nc.Drain(); err != nil {
		t.Fatalf("Drain: %v", err)
	}
	if err := unsubscribe(); err != nil {
		t.Fatalf("drain 中の解除がエラーになる: %v", err)
	}

	<-c.closed
	if err := unsubscribeClosed(); err != nil {
		t.Fatalf("閉じた後の解除がエラーになる: %v", err)
	}
}

// 半開きの接続(分断で RST が届かない)を 1 分以内に断として検知できるよう、ping を短くしている。
// 既定値(2 分 × 2)のままだと、検知までの数分間、他 Pod のイベントが黙って届かない。
func TestNATS_DetectsStaleConnectionWithinAMinute(t *testing.T) {
	c := openTestNATS(t)
	t.Cleanup(func() { _ = c.Close() })

	opts := c.nc.Opts
	if worst := opts.PingInterval * time.Duration(opts.MaxPingsOut+1); worst > time.Minute {
		t.Fatalf("半開き接続の検知に最大 %v かかる(PingInterval=%v, MaxPingsOut=%d)", worst, opts.PingInterval, opts.MaxPingsOut)
	}
}
