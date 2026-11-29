package storage

import (
	"bytes"
	"context"
	"image/color"
	"io"
	"net/http"
	"testing"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/testcontainers/testcontainers-go/modules/minio"

	"github.com/bright-room/mindstock/server/internal/config"
)

func TestS3StoreAndURL(t *testing.T) {
	if testing.Short() {
		t.Skip("skipping container test in short mode")
	}
	ctx := context.Background()

	ctr, err := minio.Run(ctx, "minio/minio:latest")
	if err != nil {
		t.Fatalf("start minio: %v", err)
	}
	t.Cleanup(func() { _ = ctr.Terminate(context.Background()) })

	addr, err := ctr.ConnectionString(ctx)
	if err != nil {
		t.Fatal(err)
	}
	cfg := config.StorageConfig{
		Endpoint:  "http://" + addr,
		Region:    "us-east-1",
		Bucket:    "mindstock-images",
		AccessKey: ctr.Username,
		SecretKey: ctr.Password,
	}

	admin := s3.New(s3.Options{
		Region:       cfg.Region,
		BaseEndpoint: aws.String(cfg.Endpoint),
		UsePathStyle: true,
		Credentials:  credentials.NewStaticCredentialsProvider(cfg.AccessKey, cfg.SecretKey, ""),
	})
	if _, err := admin.CreateBucket(ctx, &s3.CreateBucketInput{Bucket: aws.String(cfg.Bucket)}); err != nil {
		t.Fatalf("create bucket: %v", err)
	}

	st, err := NewS3(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}

	in := encodePNG(t, solid(800, 600, color.RGBA{30, 120, 200, 255}))
	want, _, err := process(bytes.NewReader(in))
	if err != nil {
		t.Fatal(err)
	}
	key, err := st.Store(ctx, bytes.NewReader(in))
	if err != nil {
		t.Fatalf("Store: %v", err)
	}
	u, err := st.URL(ctx, key)
	if err != nil {
		t.Fatalf("URL: %v", err)
	}

	resp, err := http.Get(u.String())
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status = %d, want 200", resp.StatusCode)
	}
	if ct := resp.Header.Get("Content-Type"); ct != "image/jpeg" {
		t.Errorf("Content-Type = %q, want image/jpeg", ct)
	}
	got, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, want) {
		t.Error("downloaded bytes differ from processed image")
	}
}
