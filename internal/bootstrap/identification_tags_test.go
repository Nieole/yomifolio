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

// Identification appends source tags only after the vote threshold, the blocklist and the per-series
// cap, over the union of every identified source; existing tags stay, the settings apply at once,
// and the receipt undoes the additions.
func TestIdentificationTagPolicy(t *testing.T) {
	ctx := t.Context()
	store, cfg := fixture(t)
	root := t.TempDir()
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Comics", Path: root, ScanMode: "none", ScanFormats: "cbz"})
	if err != nil {
		t.Fatal(err)
	}
	ids := map[string]int64{}
	base := map[string]int{}
	for i, name := range []string{"Delta", "Echo"} {
		s, e := store.CreateSeries(ctx, database.CreateSeriesParams{LibraryID: lib.ID, Name: name, Path: filepath.Join(root, name)})
		if e != nil {
			t.Fatal(e)
		}
		ids[name], base[name] = s.ID, (i+1)*100
	}
	if _, err = store.DB().ExecContext(ctx, `INSERT INTO tags(name) VALUES('手动')`); err != nil {
		t.Fatal(err)
	}
	if _, err = store.DB().ExecContext(ctx, `INSERT INTO series_tags(series_id,tag_id) SELECT ?, id FROM tags WHERE name='手动'`, ids["Delta"]); err != nil {
		t.Fatal(err)
	}
	sources := &recordingSources{queries: map[string][]string{}, search: func(_ context.Context, source, query string) ([]*metadata.SeriesMetadata, int, error) {
		b, ok := base[query]
		if !ok {
			return nil, 0, errors.New("source down")
		}
		switch source {
		case "bangumi":
			votes := []metadata.TagVote{{Name: "动作", Count: 50}, {Name: "漫画", Count: 40}, {Name: "日本", Count: 30}, {Name: "2010", Count: 25}, {Name: "已购", Count: 20}, {Name: "恋爱", Count: 15}, {Name: "冷门", Count: 3}}
			var tags []string
			for _, v := range votes {
				tags = append(tags, v.Name)
			}
			return []*metadata.SeriesMetadata{{Title: query, SourceID: b + 1, SourceURL: fmt.Sprintf("https://bgm.tv/subject/%d", b+1), Tags: tags, TagVotes: votes}}, 1, nil
		case "anilist":
			// AniList reports no votes: its tags skip the threshold and still meet the blocklist and cap.
			return []*metadata.SeriesMetadata{{Title: query, SourceID: b + 11, SourceURL: fmt.Sprintf("https://anilist.co/manga/%d", b+11), Tags: []string{"Action", "动作", "Manga", "Romance"}}}, 1, nil
		}
		return nil, 0, errors.New("source down")
	}}
	process, err := bootstrap.Open(ctx, store, cfg, bootstrap.Options{Sources: api.ExternalSources{Metadata: sources.provider, Unthrottled: true}, Now: (&testClock{now: time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)}).Now})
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
	three, ten := 3, 10
	snapshot.Scrapers.TagMaxAdded = &three
	snapshot.Scrapers.TagMinVotes = &ten
	cfg.Replace(&snapshot)
	issued, err := delegated.New(delegated.NewSQLStore(store.DB())).Issue(ctx, 1, delegated.Restrictions{UserID: 1, Name: "agent", LibraryIDs: []int64{lib.ID}, Capabilities: []string{delegated.MetadataWrite, delegated.Read}})
	if err != nil {
		t.Fatal(err)
	}
	httpClient := *server.Client()
	httpClient.Transport = &bearerTransport{base: server.Client().Transport, token: issued.Token}
	session, err := mcp.NewClient(&mcp.Implementation{Name: "agent", Version: "1"}, nil).Connect(ctx, &mcp.StreamableClientTransport{Endpoint: server.URL + "/mcp", HTTPClient: &httpClient}, &mcp.ClientSessionOptions{ProtocolVersion: "2025-11-25"})
	if err != nil {
		t.Fatal(err)
	}
	defer session.Close()
	call := func(tool string, args map[string]any, out any) {
		t.Helper()
		res, e := session.CallTool(ctx, &mcp.CallToolParams{Name: tool, Arguments: args})
		if e != nil || res.IsError {
			t.Fatalf("%s %+v %v", tool, res, e)
		}
		text, _ := res.Content[0].(*mcp.TextContent)
		if text == nil || json.Unmarshal([]byte(text.Text), out) != nil {
			t.Fatalf("%s text %+v", tool, res.Content)
		}
	}
	identify := func(key, name string) {
		t.Helper()
		var out submitView
		call("library_submit_identification_verdicts", map[string]any{"request_key": key, "verdicts": []map[string]any{{"series_id": ids[name], "verdict": "identify", "identifications": []map[string]any{
			{"source": "bangumi", "entry_id": fmt.Sprint(base[name] + 1)}, {"source": "anilist", "entry_id": fmt.Sprint(base[name] + 11)}}, "reason": "title and author match"}}}, &out)
		if len(out.Results) != 1 || out.Results[0].Outcome != "accepted" {
			t.Fatalf("identify %s %+v", name, out)
		}
	}
	tags := func(name string) []string {
		t.Helper()
		var v seriesContextView
		if e := json.Unmarshal(request("GET", fmt.Sprintf("/series/%d/context", ids[name]), "", 200).Body.Bytes(), &v); e != nil {
			t.Fatal(e)
		}
		var out []string
		for _, tag := range v.Tags {
			out = append(out, tag.Name)
		}
		slices.Sort(out)
		return out
	}
	request("POST", "/system/batch-scrape", `{}`, 200)
	waitPrefetchRuns(t, request, "completed", 1)

	// Union in priority order: Bangumi's 动作 and 恋爱 pass; 漫画, 日本, 2010 and 已购 hit the
	// default blocklist; 冷门 is under ten votes; AniList's Action takes the last of three slots.
	identify("delta", "Delta")
	if got := tags("Delta"); !slices.Equal(got, []string{"Action", "动作", "恋爱", "手动"}) {
		t.Fatalf("delta tags %v", got)
	}

	// Settings changed in place take effect on the next identification.
	snapshot = cfg.Snapshot()
	two, many := 2, 10
	snapshot.Scrapers.TagMinVotes, snapshot.Scrapers.TagMaxAdded = &two, &many
	snapshot.Scrapers.TagBlocklist = []string{"漫画", "日本", "已购", "manga", "/^[0-9]{4}$/"}
	cfg.Replace(&snapshot)
	identify("echo", "Echo")
	if got := tags("Echo"); !slices.Equal(got, []string{"Action", "Romance", "冷门", "动作", "恋爱"}) {
		t.Fatalf("echo tags %v", got)
	}

	// Undo removes the added tags and keeps the one that was there.
	var page struct {
		Operations []struct {
			ID string `json:"id"`
		} `json:"operations"`
	}
	call("library_list_metadata_operations", map[string]any{"series_id": ids["Delta"]}, &page)
	var undone struct {
		Outcome string `json:"outcome"`
	}
	call("library_undo_metadata_operation", map[string]any{"request_key": "undo-delta", "operation_id": page.Operations[0].ID}, &undone)
	if got := tags("Delta"); undone.Outcome != "changed" || !slices.Equal(got, []string{"手动"}) {
		t.Fatalf("delta after undo %s %v", undone.Outcome, got)
	}
}
