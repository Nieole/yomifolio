package api

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/bookidentity"

	"yomifolio/internal/config"
	"yomifolio/internal/database"
	"yomifolio/internal/koreader"
)

func TestMatchedKOReaderProtocolUpdatesPositionAndInvalidatesDashboard(t *testing.T) {
	c, store, _, root := newTestController(t)
	ctx := context.Background()
	cfg := c.currentConfig()
	cfg.KOReader.Enabled = true
	cfg.KOReader.MatchMode = config.KOReaderMatchModeFilePath
	c.config.Replace(&cfg)
	lib, _, book := seedBookFixture(t, store, root, "Lib", "Series", "Book.cbz", 32)
	if err := store.UpdateBookIdentity(ctx, database.UpdateBookIdentityParams{ID: book.ID, PathFingerprint: string(bookidentity.FingerprintRelativePath(lib.Path, book.Path, false)), PathFingerprintNoExt: string(bookidentity.FingerprintRelativePath(lib.Path, book.Path, true))}); err != nil {
		t.Fatal(err)
	}
	if _, err := store.CreateKOReaderAccount(ctx, database.CreateKOReaderAccountParams{Username: "device", SyncKey: "secret", Enabled: true}); err != nil {
		t.Fatal(err)
	}
	// The device's progress is the library's, not an account's: read the overview without a session,
	// through the insights routes alone.
	insights := chi.NewRouter()
	insights.Route("/api", c.reader.mountInsights)
	dashboard := func() DashboardStats {
		t.Helper()
		rec := httptest.NewRecorder()
		insights.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/stats/dashboard", nil))
		if rec.Code != 200 {
			t.Fatalf("%d %s", rec.Code, rec.Body.String())
		}
		var stats DashboardStats
		if err := json.Unmarshal(rec.Body.Bytes(), &stats); err != nil {
			t.Fatal(err)
		}
		return stats
	}
	if got := dashboard().ReadBooks; got != 0 {
		t.Fatalf("initial read count=%d", got)
	}
	for _, percentage := range []float64{.75, .25} {
		payload, _ := json.Marshal(koreader.ProgressPayload{Document: "Series/Book.cbz", Progress: "/page", Percentage: percentage, Device: "reader", DeviceID: "one"})
		req := httptest.NewRequest(http.MethodPut, "/syncs/progress", bytes.NewReader(payload))
		req.Header.Set("x-auth-user", "device")
		req.Header.Set("x-auth-key", koreader.HashKey("secret"))
		req.Header.Set("Accept", "application/vnd.koreader.v1+json")
		rec := httptest.NewRecorder()
		c.admin.koreaderUpdateProgress(rec, req)
		if rec.Code != 200 || rec.Header().Get("Content-Type") != "application/vnd.koreader.v1+json" || strings.Contains(rec.Body.String(), "received_at_ns") {
			t.Fatalf("protocol response=%d %s", rec.Code, rec.Body.String())
		}
		var response map[string]interface{}
		if err := json.Unmarshal(rec.Body.Bytes(), &response); err != nil {
			t.Fatal(err)
		}
		if response["state"] != "OK" || response["timestamp"] == nil || len(response) != 3 {
			t.Fatalf("wire contract=%+v", response)
		}
	}
	updated, err := store.GetBook(ctx, book.ID)
	if err != nil || updated.LastReadPage.Int64 != 8 {
		t.Fatalf("book=%+v err=%v", updated, err)
	}
	if got := dashboard().ReadBooks; got != 1 {
		t.Fatalf("production reading invalidation missing, cached count=%d", got)
	}
}
