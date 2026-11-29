package storage

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image/color"
	"io"
	"net/http"
	"testing"
	"time"

	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/wait"

	"github.com/bright-room/mindstock/server/internal/config"
	dproduct "github.com/bright-room/mindstock/server/internal/domain/product"
)

// compose.yml と同じ Garage イメージ。
const garageImage = "dxflrs/garage:v2.4.1@sha256:9c96caa2612d3411acc5b0e6701fb238dbfba33e533a6d7d3d811a4b12d0d020"

const (
	garageAdminToken = "localadmintoken"
	garageBucket     = "mindstock-images"
	garageAccessKey  = "GKdeadbeefdeadbeefdeadbeef"
	garageSecretKey  = "deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef"
)

// garageAPI は Garage の admin API を叩く。結果の JSON を out に読む(nil なら捨てる)。
func garageAPI(adminURL, method, path string, body any, out any) error {
	var rd io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return err
		}
		rd = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, adminURL+path, rd)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+garageAdminToken)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		return err
	}
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("%s %s: status %d: %s", method, path, resp.StatusCode, data)
	}
	if out != nil {
		return json.Unmarshal(data, out)
	}
	return nil
}

// retry は Garage の起動直後・layout 適用直後の一時的な失敗を短く待って再試行する。
func retry(t *testing.T, what string, fn func() error) {
	t.Helper()
	var err error
	for i := 0; i < 30; i++ {
		if err = fn(); err == nil {
			return
		}
		time.Sleep(time.Second)
	}
	t.Fatalf("%s: %v", what, err)
}

// setupGarage は docker/garage-init.sh と同じ手順で layout・bucket・固定キーを用意する。
func setupGarage(t *testing.T, adminURL string) {
	t.Helper()

	var status struct {
		Nodes []struct {
			ID string `json:"id"`
		} `json:"nodes"`
	}
	retry(t, "garage status", func() error {
		if err := garageAPI(adminURL, http.MethodGet, "/v2/GetClusterStatus", nil, &status); err != nil {
			return err
		}
		if len(status.Nodes) == 0 {
			return fmt.Errorf("no nodes yet")
		}
		return nil
	})

	var layout struct {
		Version int `json:"version"`
	}
	if err := garageAPI(adminURL, http.MethodGet, "/v2/GetClusterLayout", nil, &layout); err != nil {
		t.Fatal(err)
	}
	roles := map[string]any{"roles": []map[string]any{
		{"id": status.Nodes[0].ID, "zone": "dc1", "capacity": 1000000000, "tags": []string{}},
	}}
	if err := garageAPI(adminURL, http.MethodPost, "/v2/UpdateClusterLayout", roles, nil); err != nil {
		t.Fatal(err)
	}
	if err := garageAPI(adminURL, http.MethodPost, "/v2/ApplyClusterLayout", map[string]any{"version": layout.Version + 1}, nil); err != nil {
		t.Fatal(err)
	}

	var bucket struct {
		ID string `json:"id"`
	}
	retry(t, "create bucket", func() error {
		return garageAPI(adminURL, http.MethodPost, "/v2/CreateBucket", map[string]any{"globalAlias": garageBucket}, &bucket)
	})
	key := map[string]any{"accessKeyId": garageAccessKey, "secretAccessKey": garageSecretKey, "name": "mindstock-key"}
	if err := garageAPI(adminURL, http.MethodPost, "/v2/ImportKey", key, nil); err != nil {
		t.Fatal(err)
	}
	allow := map[string]any{
		"bucketId":    bucket.ID,
		"accessKeyId": garageAccessKey,
		"permissions": map[string]bool{"read": true, "write": true, "owner": true},
	}
	if err := garageAPI(adminURL, http.MethodPost, "/v2/AllowBucketKey", allow, nil); err != nil {
		t.Fatal(err)
	}
}

func TestS3StoreAndURL(t *testing.T) {
	if testing.Short() {
		t.Skip("skipping container test in short mode")
	}
	ctx := context.Background()

	ctr, err := testcontainers.GenericContainer(ctx, testcontainers.GenericContainerRequest{
		ContainerRequest: testcontainers.ContainerRequest{
			Image:        garageImage,
			ExposedPorts: []string{"3900/tcp", "3903/tcp"},
			Files: []testcontainers.ContainerFile{{
				HostFilePath:      "../../../../docker/garage.toml",
				ContainerFilePath: "/etc/garage.toml",
				FileMode:          0o644,
			}},
			WaitingFor: wait.ForListeningPort("3903/tcp").WithStartupTimeout(time.Minute),
		},
		Started: true,
	})
	if err != nil {
		t.Fatalf("start garage: %v", err)
	}
	t.Cleanup(func() { _ = ctr.Terminate(context.Background()) })

	host, err := ctr.Host(ctx)
	if err != nil {
		t.Fatal(err)
	}
	s3Port, err := ctr.MappedPort(ctx, "3900/tcp")
	if err != nil {
		t.Fatal(err)
	}
	adminPort, err := ctr.MappedPort(ctx, "3903/tcp")
	if err != nil {
		t.Fatal(err)
	}
	setupGarage(t, fmt.Sprintf("http://%s:%s", host, adminPort.Port()))

	st, err := NewS3(ctx, config.StorageConfig{
		Endpoint:  fmt.Sprintf("http://%s:%s", host, s3Port.Port()),
		Region:    "garage",
		Bucket:    garageBucket,
		AccessKey: garageAccessKey,
		SecretKey: garageSecretKey,
	})
	if err != nil {
		t.Fatal(err)
	}

	in := encodePNG(t, solid(800, 600, color.RGBA{30, 120, 200, 255}))
	want, _, err := process(bytes.NewReader(in))
	if err != nil {
		t.Fatal(err)
	}
	var k dproduct.ImageKey
	retry(t, "store", func() error {
		var err error
		k, err = st.Store(ctx, bytes.NewReader(in))
		return err
	})
	u, err := st.URL(ctx, k)
	if err != nil {
		t.Fatalf("URL: %v", err)
	}

	resp, err := http.Get(u.String())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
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
