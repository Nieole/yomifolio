// 本文件守外部库扫描失败时会话交给浏览器的样子：只有归类后的失败原因，失败原文（可能带服务器路径与
// SQL）只进服务端日志。

package external

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"yomifolio/internal/database"
)

// failingBooksStore 读不出本库书目，失败原文里带着一段服务器路径。
type failingBooksStore struct {
	database.Store
}

const failingBooksText = "disk I/O error under /srv/secret/manga.db"

func (failingBooksStore) ListExternalLibraryBooksByLibrary(context.Context, int64) ([]database.ExternalLibraryBookRow, error) {
	return nil, errors.New(failingBooksText)
}

// cancelOnAdvance stops the scan once it reports its first file.
type cancelOnAdvance struct{ cancel context.CancelFunc }

func (h cancelOnAdvance) Advance(int, int) { h.cancel() }

func TestAFailedScanNamesItsCauseWithoutTheErrorText(t *testing.T) {
	for _, tc := range []struct {
		name  string
		store func(database.Store) Store
		stop  bool
		want  ScanFailure
	}{
		{name: "the library's books cannot be read", store: func(s database.Store) Store { return failingBooksStore{s} }, want: ScanFailed},
		{name: "the scan is stopped", store: func(s database.Store) Store { return s }, stop: true, want: ScanCanceled},
	} {
		t.Run(tc.name, func(t *testing.T) {
			store, lib, root := newExternalTestStore(t)
			m := NewManager(tc.store(store), time.Hour)
			external := filepath.Join(root, "external")
			if err := os.MkdirAll(external, 0o755); err != nil {
				t.Fatalf("mkdir external: %v", err)
			}
			for _, name := range []string{"vol1.cbz", "vol2.cbz"} {
				if err := os.WriteFile(filepath.Join(external, name), []byte("x"), 0o644); err != nil {
					t.Fatalf("write archive: %v", err)
				}
			}
			snap, err := m.CreateSession(context.Background(), lib.ID, external, false)
			if err != nil {
				t.Fatalf("create session: %v", err)
			}
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			var handle TaskHandle = discardScanHandle{}
			if tc.stop {
				handle = cancelOnAdvance{cancel}
			}

			if _, err := m.ScanSession(ctx, snap.SessionID, handle); err == nil {
				t.Fatal("the scan succeeded")
			}

			got, err := m.GetSession(lib.ID, snap.SessionID)
			if err != nil {
				t.Fatalf("get session: %v", err)
			}
			if got.Status != "failed" || got.Failure == nil || *got.Failure != tc.want {
				t.Fatalf("status %q failure %v, want failed %q", got.Status, got.Failure, tc.want)
			}
			encoded, _ := json.Marshal(got)
			if strings.Contains(string(encoded), "/srv/secret") || strings.Contains(string(encoded), "context canceled") {
				t.Fatalf("the session carries the error text: %s", encoded)
			}
		})
	}
}
