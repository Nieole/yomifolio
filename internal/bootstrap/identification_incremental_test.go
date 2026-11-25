package bootstrap_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"yomifolio/internal/api"
	"yomifolio/internal/application/delegated"
	"yomifolio/internal/bootstrap"
	"yomifolio/internal/database"
	"yomifolio/internal/metadata"
)

// Incremental organizing needs no owner action: a real scan chains a prefetch over the series it
// added, a newly enabled source reopens not-found series for that source alone, and a packet
// older than 30 days is withheld from claims while a background refresh replaces it.
func TestIdentificationIncrementalPrefetch(t *testing.T) {
	ctx := t.Context()
	store, cfg := fixture(t)
	root := t.TempDir()
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Lib", Path: root})
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"Alpha", "Bravo", "Charlie", "Old"} {
		writeBook(t, filepath.Join(root, name, "v01.cbz"), "")
	}
	// Old was in the library long before this scan, so the chained prefetch leaves it alone.
	old, err := store.CreateSeries(ctx, database.CreateSeriesParams{Name: "Old", LibraryID: lib.ID, Path: filepath.Join(root, "Old")})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.DB().ExecContext(ctx, `UPDATE series SET created_at='2020-01-01 00:00:00' WHERE id=?`, old.ID); err != nil {
		t.Fatal(err)
	}
	sources := &recordingSources{queries: map[string][]string{}, search: func(_ context.Context, source, query string) ([]*metadata.SeriesMetadata, int, error) {
		if source == "mangadex" {
			return nil, 0, errors.New("source down")
		}
		return []*metadata.SeriesMetadata{{Title: query, SourceID: len(query)}}, 1, nil
	}}
	clock := &testClock{now: time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)}
	process, err := bootstrap.Open(ctx, store, cfg, bootstrap.Options{Sources: api.ExternalSources{Metadata: sources.provider, Unthrottled: true}, Now: clock.Now})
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

	issued, err := delegated.New(delegated.NewSQLStore(store.DB())).Issue(ctx, 1, delegated.Restrictions{UserID: 1, Name: "agent", LibraryIDs: []int64{lib.ID}, Capabilities: []string{delegated.MetadataWrite}})
	if err != nil {
		t.Fatal(err)
	}
	client := mcp.NewClient(&mcp.Implementation{Name: "agent", Version: "1"}, nil)
	httpClient := *server.Client()
	httpClient.Transport = &bearerTransport{base: server.Client().Transport, token: issued.Token}
	agent, err := client.Connect(ctx, &mcp.StreamableClientTransport{Endpoint: server.URL + "/mcp", HTTPClient: &httpClient}, &mcp.ClientSessionOptions{ProtocolVersion: "2025-11-25"})
	if err != nil {
		t.Fatal(err)
	}
	defer agent.Close()
	call := func(tool string, args map[string]any, out any) {
		t.Helper()
		res, e := agent.CallTool(ctx, &mcp.CallToolParams{Name: tool, Arguments: args})
		if e != nil || res.IsError {
			t.Fatalf("%s %+v %v", tool, res, e)
		}
		for _, block := range res.Content {
			if text, ok := block.(*mcp.TextContent); ok {
				if e = json.Unmarshal([]byte(text.Text), out); e != nil {
					t.Fatal(e)
				}
				return
			}
		}
		t.Fatalf("%s has no text copy", tool)
	}
	claim := func() claimView {
		t.Helper()
		var out claimView
		call("library_claim_identification_batch", map[string]any{}, &out)
		return out
	}
	submit := func(key string, verdicts ...map[string]any) {
		t.Helper()
		var out submitView
		call("library_submit_identification_verdicts", map[string]any{"request_key": key, "verdicts": verdicts}, &out)
		for _, r := range out.Results {
			if r.Outcome != "accepted" {
				t.Fatalf("verdict %+v", r)
			}
		}
	}
	ids := map[string]int64{}
	packets := func(c claimView) map[string]evidenceView {
		out := map[string]evidenceView{}
		for _, p := range c.Series {
			for name, id := range ids {
				if id == p.SeriesID {
					out[name] = p
				}
			}
		}
		return out
	}
	status := func(name string) identificationView {
		t.Helper()
		var v identificationView
		if e := json.Unmarshal(request("GET", fmt.Sprintf("/series/%d/identification", ids[name]), "", 200).Body.Bytes(), &v); e != nil {
			t.Fatal(e)
		}
		return v
	}

	// A real scan chains a prefetch over the series it added; Old keeps no packet.
	request("POST", fmt.Sprintf("/libraries/%d/scan", lib.ID), "", 200)
	waitPrefetchRuns(t, request, "completed", 1)
	rows, err := store.DB().QueryContext(ctx, `SELECT id, name FROM series WHERE library_id=?`, lib.ID)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var id int64
		var name string
		if err = rows.Scan(&id, &name); err != nil {
			t.Fatal(err)
		}
		ids[name] = id
	}
	rows.Close()
	first := packets(claim())
	if len(first) != 3 || first["Alpha"].SeriesID == 0 || first["Bravo"].SeriesID == 0 || first["Charlie"].SeriesID == 0 {
		t.Fatalf("claim after scan %+v", first)
	}
	if slices.Contains(sources.seen("bangumi"), "Old") {
		t.Fatal("chained prefetch searched a series older than the scan")
	}
	submit("s-1",
		map[string]any{"series_id": ids["Alpha"], "verdict": "not_found", "reason": "no source has it"},
		map[string]any{"series_id": ids["Bravo"], "verdict": "identify", "identifications": []map[string]any{{"source": "bangumi", "entry_id": "5"}}, "reason": "exact title"},
	)
	if v := status("Alpha"); v.Status != "not_found" || !slices.Equal(v.NotFoundSources, []string{"anilist", "bangumi"}) {
		t.Fatalf("alpha not found %+v", v)
	}

	// Enabling MyAnimeList reopens Alpha for that source only; identified Bravo stays closed.
	clock.Advance(31 * time.Minute)
	snapshot = cfg.Snapshot()
	snapshot.Scrapers.MALClientID = "client"
	cfg.Replace(&snapshot)
	bangumiBefore, mangadexBefore := len(sources.seen("bangumi")), len(sources.seen("mangadex"))
	if got := packets(claim()); got["Alpha"].SeriesID != 0 || got["Bravo"].SeriesID != 0 || got["Charlie"].SeriesID == 0 {
		t.Fatalf("claim right after enabling a source %+v", got)
	}
	waitPrefetchRuns(t, request, "completed", 2)
	reopened := packets(claim())
	alpha := reopened["Alpha"]
	malAvailable := false
	for _, src := range alpha.Sources {
		malAvailable = malAvailable || src.Source == "myanimelist" && src.Status == "available"
	}
	if alpha.SeriesID == 0 || !malAvailable || reopened["Bravo"].SeriesID != 0 {
		t.Fatalf("reopened claim %+v", reopened)
	}
	if got := len(sources.seen("bangumi")) + len(sources.seen("mangadex")); got != bangumiBefore+mangadexBefore {
		t.Fatalf("reopening searched old sources again: %d bangumi and mangadex queries, want %d", got, bangumiBefore+mangadexBefore)
	}
	submit("s-2", map[string]any{"series_id": ids["Alpha"], "verdict": "not_found", "reason": "not on myanimelist either"})
	if v := status("Alpha"); v.Status != "not_found" || !slices.Equal(v.NotFoundSources, []string{"anilist", "bangumi", "myanimelist"}) {
		t.Fatalf("alpha after new source %+v", v)
	}
	if v := status("Bravo"); v.Status != "identified" {
		t.Fatalf("bravo reopened %+v", v)
	}

	// After 30 days Charlie's packet is withheld while a background refresh replaces it.
	clock.Advance(31 * 24 * time.Hour)
	if got := claim(); len(got.Series) != 0 || got.EmptyReason != "prefetch_pending" {
		t.Fatalf("claim with a stale packet %+v", got)
	}
	waitPrefetchRuns(t, request, "completed", 3)
	refreshed := packets(claim())
	fetched, err := time.Parse(time.RFC3339Nano, refreshed["Charlie"].FetchedAt)
	if err != nil || !fetched.Equal(clock.Now()) || len(refreshed) != 1 {
		t.Fatalf("refreshed claim %+v %v", refreshed, err)
	}
	if slices.Contains(sources.seen("bangumi"), "Old") {
		t.Fatal("a refresh searched a series that never had a packet")
	}
}
