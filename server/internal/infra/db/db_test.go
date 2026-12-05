package db_test

import (
	"context"
	"sync"
	"testing"

	"github.com/testcontainers/testcontainers-go"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"

	"github.com/bright-room/mindstock/server/internal/infra/db"
)

// 複数 Pod が空の DB に同時に起動しても、AutoMigrate が競合してエラーにならないこと。
func TestOpen_ConcurrentMigrate(t *testing.T) {
	ctx := context.Background()
	ctr, err := tcpostgres.Run(ctx, "postgres:18-alpine",
		tcpostgres.WithDatabase("mindstock"),
		tcpostgres.WithUsername("mindstock"),
		tcpostgres.WithPassword("mindstock"),
		tcpostgres.BasicWaitStrategies(),
	)
	if err != nil {
		t.Fatalf("start postgres container: %v", err)
	}
	t.Cleanup(func() { _ = testcontainers.TerminateContainer(ctr) })
	dsn, err := ctr.ConnectionString(ctx, "sslmode=disable")
	if err != nil {
		t.Fatalf("connection string: %v", err)
	}

	const pods = 8
	var wg sync.WaitGroup
	errs := make(chan error, pods)
	for range pods {
		wg.Go(func() {
			gdb, err := db.Open(dsn)
			if err != nil {
				errs <- err
				return
			}
			if sqlDB, err := gdb.DB(); err == nil {
				_ = sqlDB.Close()
			}
		})
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Errorf("Open: %v", err)
	}
}
