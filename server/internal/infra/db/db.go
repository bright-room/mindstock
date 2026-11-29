// Package db は GORM による永続化の実装。
package db

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// Open は DB に接続し、AutoMigrate を実行する。
func Open(dsn string) (*gorm.DB, error) {
	gdb, err := gorm.Open(postgres.Open(dsn), &gorm.Config{TranslateError: true, Logger: newLogger(slog.Default())})
	if err != nil {
		return nil, fmt.Errorf("open database: %w", err)
	}
	if err := gdb.AutoMigrate(&residentRow{}, &householdRow{}, &householdMemberRow{}, &invitationRow{}, &catalogItemRow{}, &productRow{}, &movementRow{}); err != nil {
		return nil, fmt.Errorf("auto migrate: %w", err)
	}
	return gdb, nil
}

// newLogger は slog に JSON で出す GORM ロガーを返す。未登録ユーザの検索で毎回出る
// "record not found" は無視し、SQL のバインド値(auth_subject など)は記録しない。
func newLogger(l *slog.Logger) logger.Interface {
	return logger.NewSlogLogger(l, logger.Config{
		SlowThreshold:             200 * time.Millisecond,
		IgnoreRecordNotFoundError: true,
		ParameterizedQueries:      true,
		LogLevel:                  logger.Warn,
	})
}

type txKey struct{}

// Tx は app.TxRunner の実装。トランザクションを ctx に載せ、Repository が conn 経由で拾う。
type Tx struct{ DB *gorm.DB }

// InTx は ctx にトランザクションが載っていれば新しく開かず、それに参加して fn を呼ぶ。
func (t Tx) InTx(ctx context.Context, fn func(context.Context) error) error {
	if _, ok := ctx.Value(txKey{}).(*gorm.DB); ok {
		return fn(ctx)
	}
	return t.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return fn(context.WithValue(ctx, txKey{}, tx))
	})
}

// conn は ctx 内のトランザクションを優先し、なければ base を返す。
func conn(ctx context.Context, base *gorm.DB) *gorm.DB {
	if tx, ok := ctx.Value(txKey{}).(*gorm.DB); ok {
		return tx.WithContext(ctx)
	}
	return base.WithContext(ctx)
}
