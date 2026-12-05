package eventbus

import (
	"fmt"
	"log/slog"
	"sync"

	"github.com/nats-io/nats.go"
)

// natsConn は core NATS による Conn の実装(JetStream は使わない)。
type natsConn struct {
	nc *nats.Conn

	mu           sync.Mutex
	nextID       int
	interrupters map[int]func()
}

func openNATS(rawURL string) (*natsConn, error) {
	c := &natsConn{interrupters: map[int]func(){}}
	nc, err := nats.Connect(rawURL,
		nats.Name("mindstock"),
		// 一時的な断では諦めず、つながるまで再接続し続ける。
		nats.MaxReconnects(-1),
		nats.DisconnectErrHandler(func(_ *nats.Conn, err error) {
			slog.Warn("event bus disconnected", "error", err)
			c.interrupt()
		}),
		nats.ReconnectHandler(func(_ *nats.Conn) {
			slog.Info("event bus reconnected")
			c.interrupt()
		}),
	)
	if err != nil {
		return nil, fmt.Errorf("connect event bus: %w", err)
	}
	c.nc = nc
	return c, nil
}

func (c *natsConn) Publish(topic string, payload []byte) error {
	return c.nc.Publish(topic, payload)
}

func (c *natsConn) Subscribe(topic string, onMessage func([]byte), onInterrupt func()) (func() error, error) {
	sub, err := c.nc.Subscribe(topic, func(m *nats.Msg) { onMessage(m.Data) })
	if err != nil {
		return nil, fmt.Errorf("subscribe %s: %w", topic, err)
	}
	// 購読がサーバに届いてから返す。直後に他の接続から送られたものを取りこぼさないため。
	if err := c.nc.Flush(); err != nil {
		_ = sub.Unsubscribe()
		return nil, fmt.Errorf("flush subscribe %s: %w", topic, err)
	}
	c.mu.Lock()
	id := c.nextID
	c.nextID++
	c.interrupters[id] = onInterrupt
	c.mu.Unlock()
	return func() error {
		c.mu.Lock()
		delete(c.interrupters, id)
		c.mu.Unlock()
		return sub.Unsubscribe()
	}, nil
}

func (c *natsConn) Close() error {
	return c.nc.Drain()
}

// interrupt は登録された全購読に取りこぼしの可能性を知らせる。
func (c *natsConn) interrupt() {
	c.mu.Lock()
	fns := make([]func(), 0, len(c.interrupters))
	for _, fn := range c.interrupters {
		fns = append(fns, fn)
	}
	c.mu.Unlock()
	for _, fn := range fns {
		fn()
	}
}
