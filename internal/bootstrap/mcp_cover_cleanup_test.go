package bootstrap_test

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"yomifolio/internal/bootstrap"
	"yomifolio/internal/config"
	"yomifolio/internal/database"
	"yomifolio/internal/task"
)

// Cleanup keeps its boundaries for receipts of the cover primitive: metadata_write cannot clean,
// referenced material survives, failures and pending journals persist across a reopen, and
// revocation or cancellation stops accepted runs at their checkpoints.
func TestMCPCoverCleanupBoundaries(t *testing.T) {
	ctx := t.Context()
	store, cfg := fixture(t)
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Comics", Path: t.TempDir(), ScanMode: "none"})
	if err != nil {
		t.Fatal(err)
	}
	// A second library is the foreign scope the cleanup credential must not reach.
	if _, err = store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Elsewhere", Path: t.TempDir(), ScanMode: "none"}); err != nil {
		t.Fatal(err)
	}
	cleanupGate := &cleanupProgressGate{}
	options := bootstrap.Options{Tasks: task.Config{Publish: cleanupGate.publish}}
	process, err := bootstrap.Open(ctx, store, cfg, options)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { process.Close() }()
	router := chi.NewRouter()
	process.HTTP.SetupRoutes(router)
	server := httptest.NewTLSServer(router)
	defer func() { server.Close() }()
	snapshot := cfg.Snapshot()
	snapshot.MCP.PublicURL = server.URL
	cfg.Replace(&snapshot)
	var cookie *http.Cookie
	csrf := ""
	web := func(method, path string, body any, status int) []byte {
		t.Helper()
		raw, _ := json.Marshal(body)
		req, e := http.NewRequestWithContext(ctx, method, server.URL+"/api"+path, strings.NewReader(string(raw)))
		if e != nil {
			t.Fatal(e)
		}
		req.Header.Set("Content-Type", "application/json")
		if cookie != nil {
			req.AddCookie(cookie)
			req.Header.Set("X-CSRF-Token", csrf)
		}
		response, e := server.Client().Do(req)
		if e != nil {
			t.Fatal(e)
		}
		defer response.Body.Close()
		data, e := io.ReadAll(response.Body)
		if e != nil || response.StatusCode != status {
			t.Fatalf("web %s %s: %d %s %v", method, path, response.StatusCode, data, e)
		}
		if path == "/auth/setup" {
			cookie = response.Cookies()[0]
		}
		return data
	}
	var login struct {
		CSRF string `json:"csrf_token"`
	}
	_ = json.Unmarshal(web("POST", "/auth/setup", map[string]string{"username": "owner", "password": "correct horse battery staple"}, 200), &login)
	csrf = login.CSRF
	var issued struct{ ID, Token string }
	_ = json.Unmarshal(web("POST", "/mcp/credentials", map[string]any{"user_id": 1, "name": "writer", "library_ids": []int64{lib.ID}, "capabilities": []string{"read", "metadata_write"}}, 200), &issued)
	session, err := mcp.NewClient(&mcp.Implementation{Name: "cover-cleanup", Version: "1"}, nil).Connect(ctx, &mcp.StreamableClientTransport{Endpoint: server.URL + "/mcp", HTTPClient: &http.Client{Transport: &bearerTransport{base: server.Client().Transport, token: issued.Token}}}, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = session.Close() }()
	call := func(name string, input any) map[string]any {
		t.Helper()
		result, e := session.CallTool(ctx, &mcp.CallToolParams{Name: name, Arguments: input})
		if e != nil || result.IsError {
			t.Fatalf("%s: %+v %v", name, result, e)
		}
		raw, _ := json.Marshal(result.StructuredContent)
		out := map[string]any{}
		_ = json.Unmarshal(raw, &out)
		return out
	}

	// Each series has one archive book whose first page (red) is its generated cover and whose
	// second page (blue) is the better one.
	img := func(c color.Color) []byte {
		m := image.NewRGBA(image.Rect(0, 0, 64, 96))
		for y := 0; y < 96; y++ {
			for x := 0; x < 64; x++ {
				m.Set(x, y, c)
			}
		}
		var b bytes.Buffer
		if e := png.Encode(&b, m); e != nil {
			t.Fatal(e)
		}
		return b.Bytes()
	}
	coverSeries := func(name string) (int64, int64) {
		t.Helper()
		series, e := store.CreateSeries(ctx, database.CreateSeriesParams{Name: name, Path: filepath.Join(lib.Path, name), LibraryID: lib.ID})
		if e != nil {
			t.Fatal(e)
		}
		path := filepath.Join(lib.Path, name+".cbz")
		f, e := os.Create(path)
		if e != nil {
			t.Fatal(e)
		}
		z := zip.NewWriter(f)
		for i, b := range [][]byte{img(color.RGBA{R: 220, A: 255}), img(color.RGBA{B: 220, A: 255})} {
			w, e := z.Create(fmt.Sprintf("%02d.png", i+1))
			if e != nil {
				t.Fatal(e)
			}
			if _, e = w.Write(b); e != nil {
				t.Fatal(e)
			}
		}
		if e = z.Close(); e != nil {
			t.Fatal(e)
		}
		if e = f.Close(); e != nil {
			t.Fatal(e)
		}
		modified := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
		book, e := store.CreateBook(ctx, database.CreateBookParams{LibraryID: lib.ID, SeriesID: series.ID, Name: name, Path: path, Size: 123, FileModifiedAt: modified, PageCount: 2})
		if e != nil {
			t.Fatal(e)
		}
		cover := automaticCoverPath(path, modified, 123)
		full := filepath.Join(config.ThumbnailDir(cfg.Snapshot()), cover)
		if e = os.MkdirAll(filepath.Dir(full), 0755); e != nil {
			t.Fatal(e)
		}
		if e = os.WriteFile(full, img(color.RGBA{R: 220, A: 255}), 0600); e != nil {
			t.Fatal(e)
		}
		if _, e = store.DB().Exec(`UPDATE books SET cover_path=? WHERE id=?`, cover, book.ID); e != nil {
			t.Fatal(e)
		}
		return series.ID, book.ID
	}
	improve := func(key string, series, book int64) map[string]any {
		t.Helper()
		current := call("library_get_series", map[string]any{"series_id": series})["current"].(map[string]any)
		return call("library_improve_series_cover", map[string]any{"request_key": key, "series_id": series, "expected_cover": current["cover"],
			"cover": map[string]any{"book_id": book, "page": 2, "quality_compared": true, "reason": "Page two is complete upright artwork, unlike page one"}})
	}

	plainSeries, plainBook := coverSeries("Plain")
	verifyCleanup(t, session, call, web, improve("cleanup13-source", plainSeries, plainBook))

	series, book := coverSeries("Cover series")
	original := improve("cover-success", series, book)
	undo := call("library_undo_metadata_operation", map[string]any{"request_key": "cover-undo", "operation_id": original["id"]})
	if original["outcome"] != "changed" || undo["outcome"] != "changed" {
		t.Fatalf("cover %+v undo %+v", original, undo)
	}
	verifyCleanedAfterReopen := verifyCoverCleanup(t, store, cfg, process.Application.Engine, router, call, web, original, undo, book, cleanupGate)

	// Reopen the production graph and SQLite connection, keeping the browser session.
	_ = session.Close()
	server.Close()
	process.Close()
	if err = store.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := database.NewStore(cfg.Snapshot().Database.Path)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	process, err = bootstrap.Open(ctx, reopened, cfg, options)
	if err != nil {
		t.Fatal(err)
	}
	router = chi.NewRouter()
	process.HTTP.SetupRoutes(router)
	server = httptest.NewTLSServer(router)
	verifyCleanedAfterReopen(web)
}
