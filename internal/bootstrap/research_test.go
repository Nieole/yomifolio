package bootstrap_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"strings"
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

type researchPacket struct {
	Queries    []string `json:"queries"`
	Researches []struct {
		Query string `json:"query"`
		At    string `json:"at"`
	} `json:"researches"`
	Sources []struct {
		Source     string `json:"source"`
		Status     string `json:"status"`
		Candidates []struct {
			EntryID string `json:"entry_id"`
			Signals struct {
				TitleMatches bool `json:"title_matches"`
			} `json:"signals"`
		} `json:"candidates"`
	} `json:"sources"`
}

func (p researchPacket) entries(source string) ([]string, string) {
	for _, s := range p.Sources {
		if s.Source == source {
			ids := []string{}
			for _, c := range s.Candidates {
				ids = append(ids, c.EntryID)
			}
			return ids, s.Status
		}
	}
	return nil, ""
}

// Researching one series with a custom term merges the results into its evidence packet through
// the owner web entry and the metadata_write MCP tool alike: earlier candidates stay, duplicates
// and excluded candidates are dropped, a failing source keeps what it had, and the term and time
// are recorded. The search is a run that can be read and cancelled and survives a disconnect.
func TestResearchMergesCustomSearchIntoEvidencePacket(t *testing.T) {
	ctx := t.Context()
	store, cfg := fixture(t)
	root := t.TempDir()
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Comics", Path: root, ScanMode: "none", ScanFormats: "cbz"})
	if err != nil {
		t.Fatal(err)
	}
	series, err := store.CreateSeries(ctx, database.CreateSeriesParams{LibraryID: lib.ID, Name: "Foo", Path: filepath.Join(root, "Foo")})
	if err != nil {
		t.Fatal(err)
	}
	bare, err := store.CreateSeries(ctx, database.CreateSeriesParams{LibraryID: lib.ID, Name: "Bare", Path: filepath.Join(root, "Bare")})
	if err != nil {
		t.Fatal(err)
	}
	// AniList 77 was vetoed for Foo, so it is an excluded candidate.
	if _, err = store.DB().ExecContext(ctx, `INSERT INTO metadata_reviews(series_id,provider,source_url,source_id,status,raw_payload) VALUES(?,'AniList','',77,'rejected','{}')`, series.ID); err != nil {
		t.Fatal(err)
	}
	gate, entered := make(chan struct{}), make(chan struct{}, 8)
	sources := &recordingSources{queries: map[string][]string{}, search: func(ctx context.Context, source, query string) ([]*metadata.SeriesMetadata, int, error) {
		if strings.HasPrefix(query, "Blocked") && source == "bangumi" {
			entered <- struct{}{}
			select {
			case <-gate:
			case <-ctx.Done():
				return nil, 0, ctx.Err()
			}
		}
		switch {
		case query == "Bare":
			return nil, 0, errors.New("prefetch finds nothing for Bare")
		case query == "Foo" && source == "bangumi":
			return []*metadata.SeriesMetadata{{Title: "Foo", SourceID: 101}}, 1, nil
		case query == "Foo" && source == "mangadex":
			return []*metadata.SeriesMetadata{{Title: "Foo", SourceID: 301}}, 1, nil
		case source == "bangumi":
			return []*metadata.SeriesMetadata{{Title: "Foo", SourceID: 101}, {Title: query, SourceID: 201}, {Title: query, SourceID: 202}, {Title: query, SourceID: 203}, {Title: query, SourceID: 204}}, 5, nil
		case source == "anilist":
			return []*metadata.SeriesMetadata{{Title: query, SourceID: 77}, {Title: query, SourceID: 79}}, 2, nil
		}
		return nil, 0, errors.New(source + " is down")
	}}
	process, err := bootstrap.Open(ctx, store, cfg, bootstrap.Options{Sources: api.ExternalSources{Metadata: sources.provider, Unthrottled: true}})
	if err != nil {
		t.Fatal(err)
	}
	defer process.Close()
	request := sourceHTTP(t, process)
	request("POST", fmt.Sprintf("/libraries/%d/scrape", lib.ID), `{}`, 200)
	waitPrefetchRuns(t, request, "completed", 1)
	packet := func(id int64) researchPacket {
		t.Helper()
		var p researchPacket
		if err := json.Unmarshal(request("GET", fmt.Sprintf("/series/%d/identification/evidence", id), "", 200).Body.Bytes(), &p); err != nil {
			t.Fatal(err)
		}
		return p
	}
	if ids, status := packet(series.ID).entries("mangadex"); status != "available" || !slices.Equal(ids, []string{"301"}) {
		t.Fatalf("prefetched mangadex %v %s", ids, status)
	}

	// Search terms are bounded: blank, overlong, control characters and punctuation-only are refused.
	path := fmt.Sprintf("/series/%d/identification/research", series.ID)
	for _, bad := range []string{`{"query":"  "}`, `{"query":"` + strings.Repeat("あ", 101) + `"}`, `{"query":"Foo\u0007"}`, `{"query":"!!!"}`, `{}`} {
		request("POST", path, bad, 400)
	}
	request("POST", "/series/999999/identification/research", `{"query":"Foo"}`, 404)

	var started struct {
		RunID    int64  `json:"run_id"`
		SeriesID int64  `json:"series_id"`
		Query    string `json:"query"`
	}
	if err = json.Unmarshal(request("POST", path, `{"query":"  Foo Alt  "}`, 202).Body.Bytes(), &started); err != nil {
		t.Fatal(err)
	}
	if started.RunID == 0 || started.SeriesID != series.ID || started.Query != "Foo Alt" {
		t.Fatalf("started %+v", started)
	}
	waitResearchRuns(t, request, "completed", 1)
	got := packet(series.ID)
	if ids, status := got.entries("bangumi"); status != "available" || !slices.Equal(ids, []string{"101", "201", "202", "203"}) {
		t.Fatalf("bangumi merge %v %s", ids, status)
	}
	if ids, _ := got.entries("anilist"); !slices.Equal(ids, []string{"79"}) {
		t.Fatalf("anilist kept an excluded candidate: %v", ids)
	}
	if ids, status := got.entries("mangadex"); status != "available" || !slices.Equal(ids, []string{"301"}) {
		t.Fatalf("failing source lost its candidates: %v %s", ids, status)
	}
	if !slices.Equal(got.Queries, []string{"Foo"}) || len(got.Researches) != 1 || got.Researches[0].Query != "Foo Alt" || got.Researches[0].At == "" {
		t.Fatalf("research record %+v %+v", got.Queries, got.Researches)
	}

	// A series without a packet gets one built from its local clues plus the custom search.
	request("GET", fmt.Sprintf("/series/%d/identification/evidence", bare.ID), "", 404)
	request("POST", fmt.Sprintf("/series/%d/identification/research", bare.ID), `{"query":"Bare Alt"}`, 202)
	waitResearchRuns(t, request, "completed", 2)
	if ids, _ := packet(bare.ID).entries("bangumi"); !slices.Equal(ids, []string{"101", "201", "202"}) {
		t.Fatalf("new packet bangumi %v", ids)
	}

	// When every source fails, the packet is left as it was.
	request("POST", path, `{"query":"Bare"}`, 202)
	waitResearchRuns(t, request, "completed", 3)
	if r := packet(series.ID).Researches; len(r) != 1 {
		t.Fatalf("failed research changed the packet: %+v", r)
	}

	// MCP: the metadata_write tool starts the same run; a disconnect does not cancel it.
	router := chi.NewRouter()
	process.HTTP.SetupRoutes(router)
	server := httptest.NewServer(router)
	defer server.Close()
	snapshot := cfg.Snapshot()
	snapshot.MCP.PublicURL = server.URL
	snapshot.MCP.AllowLANHTTP = true
	cfg.Replace(&snapshot)
	issued, err := delegated.New(delegated.NewSQLStore(store.DB())).Issue(ctx, 1, delegated.Restrictions{UserID: 1, Name: "research", LibraryIDs: []int64{lib.ID}, Capabilities: []string{delegated.MetadataWrite}})
	if err != nil {
		t.Fatal(err)
	}
	connect := func() *mcp.ClientSession {
		client := mcp.NewClient(&mcp.Implementation{Name: "research", Version: "1"}, nil)
		httpClient := *server.Client()
		httpClient.Transport = &bearerTransport{base: server.Client().Transport, token: issued.Token}
		session, e := client.Connect(ctx, &mcp.StreamableClientTransport{Endpoint: server.URL + "/mcp", HTTPClient: &httpClient}, &mcp.ClientSessionOptions{ProtocolVersion: "2025-11-25"})
		if e != nil {
			t.Fatal(e)
		}
		return session
	}
	call := func(session *mcp.ClientSession, name string, args map[string]any) (map[string]any, bool) {
		t.Helper()
		out, e := session.CallTool(ctx, &mcp.CallToolParams{Name: name, Arguments: args})
		if e != nil {
			t.Fatal(e)
		}
		raw, _ := json.Marshal(out.StructuredContent)
		var m map[string]any
		_ = json.Unmarshal(raw, &m)
		return m, out.IsError
	}
	session := connect()
	if _, isErr := call(session, "library_research_series", map[string]any{"series_id": 999999, "query": "Foo"}); !isErr {
		t.Fatal("unknown series accepted")
	}
	if _, isErr := call(session, "library_research_series", map[string]any{"series_id": series.ID, "query": ""}); !isErr {
		t.Fatal("blank query accepted")
	}
	run, isErr := call(session, "library_research_series", map[string]any{"series_id": series.ID, "query": "Blocked One"})
	if isErr || run["run_id"] == nil {
		t.Fatalf("mcp research %+v", run)
	}
	<-entered
	_ = session.Close()
	close(gate)
	waitResearchRuns(t, request, "completed", 4)
	if r := packet(series.ID).Researches; len(r) != 2 || r[1].Query != "Blocked One" {
		t.Fatalf("mcp research not merged: %+v", r)
	}

	// The credential reads and cancels its own research run.
	gate = make(chan struct{})
	defer close(gate)
	session = connect()
	defer session.Close()
	run, _ = call(session, "library_research_series", map[string]any{"series_id": series.ID, "query": "Blocked Two"})
	<-entered
	if read, isErr := call(session, "library_get_run", map[string]any{"run_id": run["run_id"]}); isErr || read["status"] != "running" {
		t.Fatalf("get run %+v", read)
	}
	if _, isErr = call(session, "library_cancel_run", map[string]any{"run_id": run["run_id"]}); isErr {
		t.Fatal("cancel refused")
	}
	waitResearchRuns(t, request, "cancelled", 1)
	if r := packet(series.ID).Researches; len(r) != 2 {
		t.Fatalf("cancelled research merged: %+v", r)
	}
}

func waitResearchRuns(t *testing.T, request func(string, string, string, int) *httptest.ResponseRecorder, status string, n int) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for {
		var runs []prefetchRun
		if err := json.Unmarshal(request("GET", "/system/tasks?type=identification_research", "", 200).Body.Bytes(), &runs); err != nil {
			t.Fatal(err)
		}
		count := 0
		for _, r := range runs {
			if r.Status == status {
				count++
			}
		}
		if count >= n {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("waiting for %d %s research runs: %+v", n, status, runs)
		}
		time.Sleep(10 * time.Millisecond)
	}
}
