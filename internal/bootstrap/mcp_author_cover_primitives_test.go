package bootstrap_test

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha1"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"yomifolio/internal/api"
	"yomifolio/internal/application/delegated"
	"yomifolio/internal/bootstrap"
	"yomifolio/internal/config"
	"yomifolio/internal/database"
	"yomifolio/internal/metadata"
)

// Author correction and cover improvement are standalone metadata_write primitives: corrections
// need the series' identified source to credit the replacement, covers only replace the
// unlocked archive-generated cover, and both leave ordinary enrichment receipts.
func TestMCPAuthorAndCoverPrimitives(t *testing.T) {
	ctx := t.Context()
	store, cfg := fixture(t)
	root := t.TempDir()
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Comics", Path: root, ScanMode: "none", ScanFormats: "cbz"})
	if err != nil {
		t.Fatal(err)
	}
	makeSeries := func(name string) int64 {
		s, e := store.CreateSeries(ctx, database.CreateSeriesParams{LibraryID: lib.ID, Name: name, Path: filepath.Join(root, name)})
		if e != nil {
			t.Fatal(e)
		}
		return s.ID
	}
	alpha, beta := makeSeries("Alpha"), makeSeries("Beta")
	// Both series share the exact credit; correcting Alpha must not touch it for Beta.
	if _, err = store.DB().Exec(`INSERT INTO authors(name,role) VALUES('Alias','Artist')`); err != nil {
		t.Fatal(err)
	}
	for _, id := range []int64{alpha, beta} {
		if _, err = store.DB().Exec(`INSERT INTO series_authors SELECT ?,id FROM authors WHERE name='Alias'`, id); err != nil {
			t.Fatal(err)
		}
	}
	sources := &recordingSources{queries: map[string][]string{}, search: func(_ context.Context, source, query string) ([]*metadata.SeriesMetadata, int, error) {
		if source != "bangumi" {
			return nil, 0, nil
		}
		// The unidentified candidate credits someone the identified one does not.
		return []*metadata.SeriesMetadata{
			{Title: query, SourceID: 11, SourceURL: "https://example.org/11", Authors: []metadata.SeriesAuthor{{Name: "Canonical", Role: "Writer"}}},
			{Title: query + " Gaiden", SourceID: 12, Authors: []metadata.SeriesAuthor{{Name: "Stranger", Role: "Writer"}}},
		}, 2, nil
	}}
	process, err := bootstrap.Open(ctx, store, cfg, bootstrap.Options{Sources: api.ExternalSources{Metadata: sources.provider, Unthrottled: true}})
	if err != nil {
		t.Fatal(err)
	}
	defer process.Close()
	router := chi.NewRouter()
	process.HTTP.SetupRoutes(router)
	server := httptest.NewServer(router)
	defer server.Close()
	request := sourceHTTP(t, process)
	snapshot := cfg.Snapshot()
	snapshot.MCP.PublicURL = server.URL
	snapshot.MCP.AllowLANHTTP = true
	cfg.Replace(&snapshot)
	issued, err := delegated.New(delegated.NewSQLStore(store.DB())).Issue(ctx, 1, delegated.Restrictions{UserID: 1, Name: "agent", LibraryIDs: []int64{lib.ID}, Capabilities: []string{delegated.Read, delegated.MetadataWrite}})
	if err != nil {
		t.Fatal(err)
	}
	httpClient := *server.Client()
	httpClient.Transport = &bearerTransport{base: server.Client().Transport, token: issued.Token}
	session, err := mcp.NewClient(&mcp.Implementation{Name: "primitives", Version: "1"}, nil).Connect(ctx, &mcp.StreamableClientTransport{Endpoint: server.URL + "/mcp", HTTPClient: &httpClient}, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer session.Close()
	try := func(name string, input any) (*mcp.CallToolResult, map[string]any) {
		t.Helper()
		result, e := session.CallTool(ctx, &mcp.CallToolParams{Name: name, Arguments: input})
		if e != nil {
			t.Fatalf("%s: %v", name, e)
		}
		raw, _ := json.Marshal(result.StructuredContent)
		out := map[string]any{}
		_ = json.Unmarshal(raw, &out)
		return result, out
	}
	call := func(name string, input any) map[string]any {
		t.Helper()
		result, out := try(name, input)
		if result.IsError {
			raw, _ := json.Marshal(result.Content)
			t.Fatalf("%s: %s", name, raw)
		}
		return out
	}
	rejected := func(name string, input any, why string) {
		t.Helper()
		if result, _ := try(name, input); !result.IsError {
			t.Fatalf("%s accepted: %s", name, why)
		}
	}
	// library_get_series carries the current values the expected checks compare against.
	current := func(series int64) map[string]any {
		t.Helper()
		out, _ := call("library_get_series", map[string]any{"series_id": series})["current"].(map[string]any)
		return out
	}
	authorsOf := func(series int64) string {
		raw, _ := json.Marshal(current(series)["authors"])
		return string(raw)
	}
	alias := map[string]string{"name": "Alias", "role": "Artist"}
	canonical := map[string]string{"name": "Canonical", "role": "Writer"}
	correct := func(key string, to map[string]string) map[string]any {
		return map[string]any{"request_key": key, "series_id": alpha, "expected_authors": []any{alias},
			"corrections": []any{map[string]any{"from": alias, "to": to, "reason": "Identified entry credits the canonical pen name"}}}
	}

	// Before identification nothing supports a replacement.
	rejected("library_correct_series_authors", correct("unidentified", canonical), "no identified source")

	request("POST", "/system/batch-scrape", `{}`, 200)
	waitPrefetchRuns(t, request, "completed", 1)
	call("library_claim_identification_batch", map[string]any{"library_ids": []int64{lib.ID}})
	call("library_submit_identification_verdicts", map[string]any{"request_key": "identify", "verdicts": []any{
		map[string]any{"series_id": alpha, "verdict": "identify", "identifications": []any{map[string]any{"source": "bangumi", "entry_id": "11"}}, "reason": "title matches"}}})

	// The replacement must be credited by the identified entry, not any packet candidate.
	rejected("library_correct_series_authors", correct("stranger", map[string]string{"name": "Stranger", "role": "Writer"}), "unidentified candidate's credit")
	rejected("library_correct_series_authors", correct("invented", map[string]string{"name": "Invented", "role": "Writer"}), "invented credit")
	rejected("library_correct_series_authors", correct("wrong-role", map[string]string{"name": "Canonical", "role": "Artist"}), "credited name under a role the source does not give")
	notCurrent := correct("not-current", canonical)
	notCurrent["corrections"] = []any{map[string]any{"from": map[string]string{"name": "Ghost", "role": "Artist"}, "to": canonical, "reason": "x"}}
	notCurrent["expected_authors"] = []any{alias, map[string]string{"name": "Ghost", "role": "Artist"}}
	if out := call("library_correct_series_authors", notCurrent); out["outcome"] != "conflict" {
		t.Fatalf("stale expected group was not a conflict: %+v", out)
	}
	notMember := correct("not-member", canonical)
	notMember["corrections"] = []any{map[string]any{"from": map[string]string{"name": "Ghost", "role": "Artist"}, "to": canonical, "reason": "x"}}
	rejected("library_correct_series_authors", notMember, "replaced author outside the current group")

	applied := call("library_correct_series_authors", correct("authors", canonical))
	if applied["outcome"] != "changed" || applied["kind"] != "enrich" || authorsOf(alpha) != `[{"name":"Canonical","role":"Writer"}]` {
		t.Fatalf("correction %+v %s", applied, authorsOf(alpha))
	}
	if authorsOf(beta) != `[{"name":"Alias","role":"Artist"}]` {
		t.Fatalf("shared credit changed for another series: %s", authorsOf(beta))
	}
	if replay := call("library_correct_series_authors", correct("authors", canonical)); replay["id"] != applied["id"] || replay["replayed"] != true {
		t.Fatalf("replay %+v", replay)
	}
	changed := correct("authors", canonical)
	changed["corrections"].([]any)[0].(map[string]any)["reason"] = "Different reason"
	rejected("library_correct_series_authors", changed, "same key with a different command")
	receipt := call("library_get_metadata_operation", map[string]any{"operation_id": applied["id"]})
	if raw, _ := json.Marshal(receipt); !strings.Contains(string(raw), "canonical pen name") || !strings.Contains(string(raw), "bangumi") {
		t.Fatalf("receipt lacks reason or source: %s", raw)
	}
	// A later human credit makes the undo a conflict instead of overwriting it.
	if _, err = store.DB().Exec(`INSERT INTO authors(name,role) VALUES('Later','Writer'); INSERT INTO series_authors SELECT ?,id FROM authors WHERE name='Later'`, alpha); err != nil {
		t.Fatal(err)
	}
	if out := call("library_undo_metadata_operation", map[string]any{"request_key": "authors-undo-conflict", "operation_id": applied["id"]}); out["outcome"] != "conflict" {
		t.Fatalf("undo over a later credit %+v", out)
	}
	if _, err = store.DB().Exec(`DELETE FROM series_authors WHERE series_id=? AND author_id IN (SELECT id FROM authors WHERE name='Later')`, alpha); err != nil {
		t.Fatal(err)
	}
	if undone := call("library_undo_metadata_operation", map[string]any{"request_key": "authors-undo", "operation_id": applied["id"]}); undone["outcome"] != "changed" || authorsOf(alpha) != `[{"name":"Alias","role":"Artist"}]` {
		t.Fatalf("undo %+v %s", undone, authorsOf(alpha))
	}
	if _, err = store.DB().Exec(`UPDATE series SET locked_fields='authors' WHERE id=?`, alpha); err != nil {
		t.Fatal(err)
	}
	if out := call("library_correct_series_authors", correct("locked", canonical)); out["outcome"] != "conflict" {
		t.Fatalf("locked authors %+v", out)
	}

	// Cover: an archive-generated cover in Alpha, and a manual one in Beta.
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
	makeBook := func(series int64, name string) (int64, string) {
		path := filepath.Join(root, name+".cbz")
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
			_, _ = w.Write(b)
		}
		_ = z.Close()
		_ = f.Close()
		modified := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
		book, e := store.CreateBook(ctx, database.CreateBookParams{LibraryID: lib.ID, SeriesID: series, Name: name, Path: path, Size: 123, FileModifiedAt: modified, PageCount: 2})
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
		return book.ID, cover
	}
	alphaBook, oldCover := makeBook(alpha, "alpha")
	betaBook, _ := makeBook(beta, "beta")
	improve := func(key string, series, book int64, page int) map[string]any {
		return map[string]any{"request_key": key, "series_id": series, "expected_cover": current(series)["cover"],
			"cover": map[string]any{"book_id": book, "page": page, "quality_compared": true, "reason": "Page 2 is complete artwork; page 1 is an advertisement"}}
	}
	rejected("library_improve_series_cover", improve("foreign", alpha, betaBook, 2), "another series' book")
	rejected("library_improve_series_cover", improve("beyond", alpha, alphaBook, 9), "page beyond the book")
	uncompared := improve("uncompared", alpha, alphaBook, 2)
	uncompared["cover"].(map[string]any)["quality_compared"] = false
	rejected("library_improve_series_cover", uncompared, "no comparison")
	cover := call("library_improve_series_cover", improve("cover", alpha, alphaBook, 2))
	state := current(alpha)
	if cover["outcome"] != "changed" || state["cover"].(map[string]any)["path"] == oldCover {
		t.Fatalf("cover %+v %+v", cover, state)
	}
	// A cover locked after the change makes its undo a conflict.
	if _, err = store.DB().Exec(`UPDATE books SET cover_locked=1 WHERE id=?`, alphaBook); err != nil {
		t.Fatal(err)
	}
	if out := call("library_undo_metadata_operation", map[string]any{"request_key": "cover-undo-locked", "operation_id": cover["id"]}); out["outcome"] != "conflict" {
		t.Fatalf("undo over a locked cover %+v", out)
	}
	if _, err = store.DB().Exec(`UPDATE books SET cover_locked=0 WHERE id=?`, alphaBook); err != nil {
		t.Fatal(err)
	}
	undone := call("library_undo_metadata_operation", map[string]any{"request_key": "cover-undo", "operation_id": cover["id"]})
	if undone["outcome"] != "changed" {
		t.Fatalf("cover undo %+v", undone)
	}
	verifyPrimitiveCoverCleanup(t, store, cfg, lib.ID, server, request, cover, undone)
	verifyPrimitiveCoverCancellation(t, process, cfg, server, issued.Token, filepath.Join(root, "alpha.cbz"), lib.ID, improve("cancelled", alpha, alphaBook, 2), func() any {
		return current(alpha)
	})
	// A manual cover is protected: the series is a conflict, never rewritten.
	if _, err = store.DB().Exec(`UPDATE books SET cover_path='manual/upload.jpg' WHERE id=?`, betaBook); err != nil {
		t.Fatal(err)
	}
	manual := improve("manual", beta, betaBook, 2)
	manual["expected_cover"] = map[string]any{"book_id": betaBook, "path": "manual/upload.jpg", "locked": false, "automatic": true}
	if out := call("library_improve_series_cover", manual); out["outcome"] != "conflict" {
		t.Fatalf("manual cover %+v", out)
	}
	ops := call("library_list_metadata_operations", map[string]any{"series_id": alpha})
	if raw, _ := json.Marshal(ops); !strings.Contains(string(raw), cover["id"].(string)) || !strings.Contains(string(raw), applied["id"].(string)) {
		t.Fatalf("receipts not listed: %s", raw)
	}
}

// automaticCoverPath matches the scanner's archive-derived cover key.
func automaticCoverPath(path string, modified time.Time, size int64) string {
	h := fmt.Sprintf("%x", sha1.Sum([]byte(fmt.Sprintf("%s|%d|%d", path, modified.Unix(), size))))
	return h[:2] + "/" + h + ".png"
}
