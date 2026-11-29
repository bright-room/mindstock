package httpapi

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"github.com/bright-room/mindstock/server/internal/app"
	apphousehold "github.com/bright-room/mindstock/server/internal/app/household"
	dhousehold "github.com/bright-room/mindstock/server/internal/domain/household"
	"github.com/bright-room/mindstock/server/internal/events"
	"github.com/bright-room/mindstock/server/internal/http/api"
)

// eventsRoute は世帯のイベントを SSE で流す経路(gin のパターン)。
// 生成ルートと同じ :householdId を使う(名前が違うと gin が panic する)。
const eventsRoute = "/api/households/:householdId/events"

// NewEventsHandler は世帯のイベントを SSE で流すハンドラを返す。
// strict モードの生成ハンドラは 1 イベントごとに flush できないので、gin の生ルートで書く。
// 接続維持のため、ping ごとにコメント行を送る。
func NewEventsHandler(households *apphousehold.Service, broker *events.Broker, ping time.Duration) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx := c.Request.Context()
		actor, err := RequireRegistered(ctx)
		if err != nil {
			WriteError(c, err)
			return
		}
		hid, err := dhousehold.ParseID(c.Param("householdId"))
		if err != nil {
			WriteError(c, err)
			return
		}
		// 先に購読してから権限を確かめる。間で外された場合の membership.revoked を取りこぼさないため。
		sub := broker.Subscribe(hid, actor.ID)
		defer sub.Close()
		if err := households.RequireMember(ctx, actor.ID, hid); err != nil {
			WriteError(c, err)
			return
		}

		h := c.Writer.Header()
		h.Set("Content-Type", "text/event-stream")
		h.Set("Cache-Control", "no-cache")
		// リバースプロキシのバッファリングを止める。
		h.Set("X-Accel-Buffering", "no")
		c.Status(http.StatusOK)
		c.Writer.WriteHeaderNow()
		c.Writer.Flush()

		ticker := time.NewTicker(ping)
		defer ticker.Stop()
		for {
			select {
			case e := <-sub.Events():
				if err := writeEvent(c, e); err != nil {
					return
				}
			case <-sub.Done():
				// MembershipRevoked は届けると同時に Done が閉じるので、残りを書いてから終わる。
				for {
					select {
					case e := <-sub.Events():
						if err := writeEvent(c, e); err != nil {
							return
						}
					default:
						return
					}
				}
			case <-ticker.C:
				if _, err := c.Writer.WriteString(": ping\n\n"); err != nil {
					return
				}
				c.Writer.Flush()
			case <-ctx.Done():
				return
			}
		}
	}
}

// writeEvent はイベントを 1 フレーム書いて flush する。
func writeEvent(c *gin.Context, e app.Event) error {
	name, data, err := eventFrame(e)
	if err != nil {
		// 変換の登録漏れ。ストリームを閉じるので、気づけるようにログを残す
		slog.ErrorContext(c.Request.Context(), "unknown event", "error", err, "path", c.Request.URL.Path)
		return err
	}
	b, err := json.Marshal(data)
	if err != nil {
		return err
	}
	if _, err := fmt.Fprintf(c.Writer, "event: %s\ndata: %s\n\n", name, b); err != nil {
		return err
	}
	c.Writer.Flush()
	return nil
}

// eventFrame はイベントの名前と data を返す。
// EmptyEventData は map なので、nil(null になる)ではなく空の値を渡して {} にする。
func eventFrame(e app.Event) (string, any, error) {
	switch e := e.(type) {
	case app.StockChanged:
		return "stock.changed", api.ProductEventData{ProductId: uuid.UUID(e.Product)}, nil
	case app.ProductChanged:
		return "product.changed", api.ProductEventData{ProductId: uuid.UUID(e.Product)}, nil
	case app.HouseholdChanged:
		return "household.changed", api.EmptyEventData{}, nil
	case app.MembershipRevoked:
		return "membership.revoked", api.EmptyEventData{}, nil
	}
	return "", nil, fmt.Errorf("unknown event %T", e)
}
