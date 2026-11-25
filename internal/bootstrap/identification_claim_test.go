package bootstrap_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"sync"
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

type claimView struct {
	LeaseExpiresAt string         `json:"lease_expires_at"`
	EmptyReason    string         `json:"empty_reason"`
	Series         []evidenceView `json:"series"`
}

type verdictResult struct {
	SeriesID int64  `json:"series_id"`
	Outcome  string `json:"outcome"`
	Reason   string `json:"reason"`
	Status   string `json:"status"`
}

type submitView struct {
	RequestKey string          `json:"request_key"`
	Results    []verdictResult `json:"results"`
}

// testClock is the identification clock a test advances by hand.
type testClock struct {
	mu  sync.Mutex
	now time.Time
}

func (c *testClock) Now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.now
}

func (c *testClock) Advance(d time.Duration) {
	c.mu.Lock()
	c.now = c.now.Add(d)
	c.mu.Unlock()
}

// Agents claim batches of series with ready evidence packets under a lease, parallel claims never
// overlap, an expired lease frees its series, and verdicts are judged and recorded per series.
func TestIdentificationClaimAndSubmit(t *testing.T) {
	ctx := t.Context()
	store, cfg := fixture(t)
	root := t.TempDir()
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Comics", Path: root, ScanMode: "none", ScanFormats: "cbz"})
	if err != nil {
		t.Fatal(err)
	}
	second, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Second", Path: t.TempDir(), ScanMode: "none", ScanFormats: "cbz"})
	if err != nil {
		t.Fatal(err)
	}
	ids := map[string]int64{}
	base := map[string]int{}
	for i, name := range []string{"Alpha", "Bravo", "Charlie", "Delta", "Echo"} {
		s, e := store.CreateSeries(ctx, database.CreateSeriesParams{LibraryID: lib.ID, Name: name, Path: filepath.Join(root, name)})
		if e != nil {
			t.Fatal(e)
		}
		ids[name], base[name] = s.ID, (i+1)*100
	}
	foxtrot, err := store.CreateSeries(ctx, database.CreateSeriesParams{LibraryID: second.ID, Name: "Foxtrot", Path: filepath.Join(second.Path, "Foxtrot")})
	if err != nil {
		t.Fatal(err)
	}
	ids["Foxtrot"], base["Foxtrot"] = foxtrot.ID, 600
	// A human once rejected AniList 77 for Alpha, so it is an excluded candidate.
	if _, err = store.DB().ExecContext(ctx, `INSERT INTO metadata_reviews(series_id,provider,source_url,source_id,status,raw_payload) VALUES(?,'AniList','',77,'rejected','{}')`, ids["Alpha"]); err != nil {
		t.Fatal(err)
	}
	sources := &recordingSources{queries: map[string][]string{}, search: func(_ context.Context, source, query string) ([]*metadata.SeriesMetadata, int, error) {
		b, ok := base[query]
		if !ok || query == "Echo" {
			return nil, 0, errors.New("source down")
		}
		switch source {
		case "bangumi":
			return []*metadata.SeriesMetadata{{Title: query, OriginalTitle: query + " JP", SourceID: b + 1}, {Title: query + " Gaiden", SourceID: b + 2}}, 2, nil
		case "anilist":
			out := []*metadata.SeriesMetadata{{Title: query + " EN", SourceID: b + 11}}
			if query == "Alpha" {
				out = append(out, &metadata.SeriesMetadata{Title: "Alpha Wrong", SourceID: 77})
			}
			return out, len(out), nil
		}
		return nil, 0, errors.New("source down")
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

	credentials := delegated.New(delegated.NewSQLStore(store.DB()))
	connect := func(name string, capabilities ...string) (*mcp.ClientSession, string) {
		t.Helper()
		issued, e := credentials.Issue(ctx, 1, delegated.Restrictions{UserID: 1, Name: name, LibraryIDs: []int64{lib.ID, second.ID}, Capabilities: capabilities})
		if e != nil {
			t.Fatal(e)
		}
		client := mcp.NewClient(&mcp.Implementation{Name: name, Version: "1"}, nil)
		httpClient := *server.Client()
		httpClient.Transport = &bearerTransport{base: server.Client().Transport, token: issued.Token}
		session, e := client.Connect(ctx, &mcp.StreamableClientTransport{Endpoint: server.URL + "/mcp", HTTPClient: &httpClient}, &mcp.ClientSessionOptions{ProtocolVersion: "2025-11-25"})
		if e != nil {
			t.Fatal(e)
		}
		t.Cleanup(func() { _ = session.Close() })
		return session, issued.ID
	}
	call := func(session *mcp.ClientSession, tool string, args map[string]any, out any) {
		t.Helper()
		res, e := session.CallTool(ctx, &mcp.CallToolParams{Name: tool, Arguments: args})
		if e != nil || res.IsError {
			t.Fatalf("%s %+v %v", tool, res, e)
		}
		for _, block := range res.Content {
			if text, ok := block.(*mcp.TextContent); ok {
				if e = json.Unmarshal([]byte(text.Text), out); e != nil {
					t.Fatalf("%s text %q: %v", tool, text.Text, e)
				}
				return
			}
		}
		t.Fatalf("%s has no text copy", tool)
	}
	claim := func(session *mcp.ClientSession, args map[string]any) claimView {
		t.Helper()
		var out claimView
		call(session, "library_claim_identification_batch", args, &out)
		return out
	}
	claimed := func(c claimView) []int64 {
		var out []int64
		for _, s := range c.Series {
			out = append(out, s.SeriesID)
		}
		return out
	}
	submit := func(session *mcp.ClientSession, key string, verdicts ...map[string]any) submitView {
		t.Helper()
		var out submitView
		call(session, "library_submit_identification_verdicts", map[string]any{"request_key": key, "verdicts": verdicts}, &out)
		return out
	}
	outcomes := func(s submitView) map[int64]verdictResult {
		out := map[int64]verdictResult{}
		for _, r := range s.Results {
			out[r.SeriesID] = r
		}
		return out
	}
	view := func(name string) identificationView {
		t.Helper()
		var v identificationView
		if e := json.Unmarshal(request("GET", fmt.Sprintf("/series/%d/identification", ids[name]), "", 200).Body.Bytes(), &v); e != nil {
			t.Fatal(e)
		}
		return v
	}

	agentA, credentialA := connect("agent-a", delegated.MetadataWrite, delegated.Read)
	agentB, _ := connect("agent-b", delegated.MetadataWrite)
	if got := claim(agentA, map[string]any{}); len(got.Series) != 0 || got.EmptyReason != "prefetch_pending" {
		t.Fatalf("claim before prefetch %+v", got)
	}
	request("POST", "/system/batch-scrape", `{}`, 200)
	waitPrefetchRuns(t, request, "completed", 1)

	// Parallel claims never overlap; the library filter keeps Foxtrot out.
	first := claim(agentA, map[string]any{"library_ids": []int64{lib.ID}, "limit": 2})
	if got := claimed(first); !slices.Equal(got, []int64{ids["Alpha"], ids["Bravo"]}) || first.LeaseExpiresAt == "" {
		t.Fatalf("first claim %v %+v", got, first)
	}
	alpha := first.Series[0]
	for _, s := range alpha.Sources {
		for _, c := range s.Candidates {
			if c.EntryID == "77" {
				t.Fatalf("excluded candidate in claimed packet: %+v", alpha)
			}
		}
	}
	if alpha.Local.DirectoryName != "Alpha" || len(alpha.Sources) == 0 {
		t.Fatalf("claimed packet %+v", alpha)
	}
	parallel := claim(agentB, map[string]any{"library_ids": []int64{lib.ID}})
	if got := claimed(parallel); !slices.Equal(got, []int64{ids["Charlie"], ids["Delta"]}) {
		t.Fatalf("parallel claim %v", got)
	}
	if got := claim(agentB, map[string]any{"library_ids": []int64{lib.ID}}); len(got.Series) != 0 || got.EmptyReason != "all_claimed" {
		t.Fatalf("claim with everything leased %+v", got)
	}

	// After the lease expires the series are claimable again, by anyone.
	clock.Advance(31 * time.Minute)
	again := claim(agentB, map[string]any{"library_ids": []int64{lib.ID}, "limit": 2})
	if got := claimed(again); !slices.Equal(got, []int64{ids["Alpha"], ids["Bravo"]}) {
		t.Fatalf("claim after expiry %v", got)
	}

	// Partial success: agent A lost Alpha to B, but Charlie's expired lease is held by no one.
	partial := submit(agentA, "a-1",
		map[string]any{"series_id": ids["Alpha"], "verdict": "identify", "identifications": []map[string]any{{"source": "bangumi", "entry_id": "101"}}, "reason": "title and author match"},
		map[string]any{"series_id": ids["Charlie"], "verdict": "identify", "identifications": []map[string]any{{"source": "bangumi", "entry_id": "301"}, {"source": "anilist", "entry_id": "311"}}, "reason": "same title on both sources"},
	)
	got := outcomes(partial)
	if got[ids["Alpha"]].Outcome != "rejected" || got[ids["Alpha"]].Reason == "" || got[ids["Charlie"]].Outcome != "accepted" || got[ids["Charlie"]].Status != "identified" {
		t.Fatalf("partial submit %+v", partial)
	}
	charlie := view("Charlie")
	if charlie.Status != "identified" || len(charlie.Identifications) != 2 {
		t.Fatalf("charlie %+v", charlie)
	}
	for _, c := range charlie.Identifications {
		if c.Confirmer != "agent" || c.Reason != "same title on both sources" || c.ConfirmedAt == "" {
			t.Fatalf("charlie conclusion %+v", c)
		}
	}
	for _, c := range charlie.Identifications {
		if c.Source == "bangumi" && (c.EntryID != "301" || c.SourceTitle != "Charlie" || c.OriginalName != "Charlie JP") {
			t.Fatalf("bangumi conclusion %+v", c)
		}
	}
	var credentialCheck string
	if err = store.DB().QueryRowContext(ctx, `SELECT credential_id FROM series_identifications WHERE series_id=? AND source='bangumi'`, ids["Charlie"]).Scan(&credentialCheck); err != nil || credentialCheck != credentialA {
		t.Fatalf("conclusion credential %q %v", credentialCheck, err)
	}

	// Rejections: an excluded candidate, a candidate outside the packet; the rest go through.
	verdicts := []map[string]any{
		{"series_id": ids["Alpha"], "verdict": "identify", "identifications": []map[string]any{{"source": "anilist", "entry_id": "77"}}, "reason": "anilist hit"},
		{"series_id": ids["Bravo"], "verdict": "identify", "identifications": []map[string]any{{"source": "bangumi", "entry_id": "999"}}, "reason": "made up"},
		{"series_id": ids["Delta"], "verdict": "not_found", "reason": "no source has it"},
		{"series_id": ids["Echo"], "verdict": "report", "category": "suspected_duplicate", "reason": "same as Delta"},
	}
	result := submit(agentB, "b-1", verdicts...)
	got = outcomes(result)
	if got[ids["Alpha"]].Outcome != "rejected" || got[ids["Bravo"]].Outcome != "rejected" || got[ids["Alpha"]].Reason == got[ids["Bravo"]].Reason {
		t.Fatalf("rejections %+v", result)
	}
	if got[ids["Delta"]].Outcome != "accepted" || got[ids["Delta"]].Status != "not_found" || got[ids["Echo"]].Outcome != "accepted" || got[ids["Echo"]].Status != "unprocessed" {
		t.Fatalf("accepted verdicts %+v", result)
	}
	if v := view("Delta"); v.Status != "not_found" || !slices.Equal(v.NotFoundSources, []string{"anilist", "bangumi"}) {
		t.Fatalf("delta %+v", v)
	}
	if v := view("Alpha"); v.Status != "unprocessed" || len(v.Identifications) != 0 {
		t.Fatalf("rejected alpha changed %+v", v)
	}
	// Replaying the same request key returns the original result without judging again.
	if replay := submit(agentB, "b-1", verdicts...); !slices.Equal(replay.Results, result.Results) {
		t.Fatalf("replay %+v, original %+v", replay, result)
	}

	// An identification report sends the series to a human; a missing category is rejected.
	reports := outcomes(submit(agentB, "b-2",
		map[string]any{"series_id": ids["Bravo"], "verdict": "report", "category": "ambiguous_candidates", "reason": "two editions"},
		map[string]any{"series_id": ids["Alpha"], "verdict": "report", "reason": "no category"},
	))
	if reports[ids["Bravo"]].Status != "needs_human" || reports[ids["Alpha"]].Outcome != "rejected" {
		t.Fatalf("reports %+v", reports)
	}
	if v := view("Bravo"); v.Status != "needs_human" {
		t.Fatalf("bravo %+v", v)
	}

	// Authority is rechecked before writing: a credential narrowed to read is refused.
	if _, err = credentials.Narrow(ctx, 1, credentialA, delegated.Restrictions{UserID: 1, Name: "agent-a", LibraryIDs: []int64{lib.ID, second.ID}, Capabilities: []string{delegated.Read}}); err != nil {
		t.Fatal(err)
	}
	denied := outcomes(submit(agentA, "a-2", map[string]any{"series_id": ids["Alpha"], "verdict": "not_found", "reason": "nothing"}))
	if denied[ids["Alpha"]].Outcome != "rejected" || view("Alpha").Status != "unprocessed" {
		t.Fatalf("narrowed credential wrote %+v", denied)
	}

	// The second library: claim, settle, then nothing is left to process.
	agentC, _ := connect("agent-c", delegated.MetadataWrite)
	if got := claimed(claim(agentC, map[string]any{"library_ids": []int64{second.ID}})); !slices.Equal(got, []int64{ids["Foxtrot"]}) {
		t.Fatalf("second library claim %v", got)
	}
	submit(agentC, "c-1", map[string]any{"series_id": ids["Foxtrot"], "verdict": "identify", "identifications": []map[string]any{{"source": "bangumi", "entry_id": "601"}}, "reason": "exact"})
	if got := claim(agentC, map[string]any{"library_ids": []int64{second.ID}}); len(got.Series) != 0 || got.EmptyReason != "all_processed" {
		t.Fatalf("finished library claim %+v", got)
	}
	// A library outside the credential is denied like an unknown one.
	if res, e := agentC.CallTool(ctx, &mcp.CallToolParams{Name: "library_claim_identification_batch", Arguments: map[string]any{"library_ids": []int64{999}}}); e != nil || !res.IsError {
		t.Fatalf("foreign library claim %+v %v", res, e)
	}
}
