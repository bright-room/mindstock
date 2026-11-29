package storage

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"

	dproduct "github.com/bright-room/mindstock/server/internal/domain/product"

	"github.com/bright-room/mindstock/server/internal/app/product"
	"github.com/bright-room/mindstock/server/internal/config"
)

const presignExpiry = time.Hour

// S3 は S3 互換ストレージ(Garage 等)に商品画像を保存する。
type S3 struct {
	client  *s3.Client
	presign *s3.PresignClient
	bucket  string
}

var _ product.ImageStorage = (*S3)(nil)

// NewS3 は path-style・静的資格情報の S3 クライアントを作る。バケットは作成しない。
func NewS3(_ context.Context, cfg config.StorageConfig) (*S3, error) {
	client := s3.New(s3.Options{
		Region:       cfg.Region,
		BaseEndpoint: aws.String(cfg.Endpoint),
		UsePathStyle: true,
		Credentials:  credentials.NewStaticCredentialsProvider(cfg.AccessKey, cfg.SecretKey, ""),
	})
	return &S3{client: client, presign: s3.NewPresignClient(client), bucket: cfg.Bucket}, nil
}

func (s *S3) Store(ctx context.Context, raw io.Reader) (dproduct.ImageKey, error) {
	data, key, err := process(raw)
	if err != nil {
		return dproduct.ImageKey{}, err
	}
	imageKey, err := dproduct.NewImageKey(key)
	if err != nil {
		return dproduct.ImageKey{}, err
	}
	_, err = s.client.PutObject(ctx, &s3.PutObjectInput{
		Bucket:      aws.String(s.bucket),
		Key:         aws.String(key),
		Body:        bytes.NewReader(data),
		ContentType: aws.String("image/jpeg"),
	})
	if err != nil {
		return dproduct.ImageKey{}, fmt.Errorf("put object: %w", err)
	}
	return imageKey, nil
}

func (s *S3) URL(ctx context.Context, key dproduct.ImageKey) (dproduct.ImageURL, error) {
	req, err := s.presign.PresignGetObject(ctx, &s3.GetObjectInput{
		Bucket: aws.String(s.bucket),
		Key:    aws.String(key.String()),
	}, s3.WithPresignExpires(presignExpiry))
	if err != nil {
		return dproduct.ImageURL{}, fmt.Errorf("presign get object: %w", err)
	}
	return dproduct.NewImageURL(req.URL)
}
