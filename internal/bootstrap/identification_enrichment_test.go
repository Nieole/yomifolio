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

type seriesContextView struct {
	Series struct {
		Title struct {
			String string
			Valid  bool
		} `json:"title"`
		Summary struct {
			String string
		} `json:"summary"`
		Publisher struct {
			String string
		} `json:"publisher"`
		Status struct {
			String string
		} `json:"status"`
		Rating struct {
			Float64 float64
			Valid   bool
		} `json:"rating"`
		LockedFields struct {
			String string
		} `json:"locked_fields"`
		Name string `json:"name"`
	} `json:"series"`
	Tags []struct {
		Name string `json:"name"`
	} `json:"tags"`
	Authors []struct {
		Name string `json:"name"`
		Role string `json:"role"`
	} `json:"authors"`
	Links []struct {
		Name string `json:"name"`
		URL  string `json:"url"`
	} `json:"links"`
	MetadataReview struct {
		Reviews []struct {
			ID     int64  `json:"id"`
			Status string `json:"status"`
		} `json:"reviews"`
	} `json:"metadata_review"`
}

// A confirmed identification supplements the series under the fixed policy in the same operation,
// leaves an undoable receipt, and closes the series' pending proposals as superseded.
func TestIdentificationEnrichesSeries(t *testing.T) {
	ctx := t.Context()
	store, cfg := fixture(t)
	root := t.TempDir()
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Comics", Path: root, ScanMode: "none", ScanFormats: "cbz"})
	if err != nil {
		t.Fatal(err)
	}
	ids := map[string]int64{}
	base := map[string]int{}
	for i, name := range []string{"Alpha", "Bravo", "Charlie"} {
		s, e := store.CreateSeries(ctx, database.CreateSeriesParams{LibraryID: lib.ID, Name: name, Path: filepath.Join(root, name)})
		if e != nil {
			t.Fatal(e)
		}
		ids[name], base[name] = s.ID, (i+1)*100
	}
	// Alpha carries the scan placeholder title; Bravo a human title, a kept summary and a locked publisher.
	for name, sql := range map[string]string{
		"Alpha":   `UPDATE series SET title=name, locked_fields='title' WHERE id=?`,
		"Bravo":   `UPDATE series SET title='Bravo by hand', summary='kept summary', locked_fields='publisher' WHERE id=?`,
		"Charlie": `UPDATE series SET title=name, locked_fields='title' WHERE id=?`,
	} {
		if _, err = store.DB().ExecContext(ctx, sql, ids[name]); err != nil {
			t.Fatal(err)
		}
	}
	var pending int64
	if err = store.DB().QueryRowContext(ctx, `INSERT INTO metadata_reviews(series_id,provider,source_url,source_id,status,raw_payload) VALUES(?,'Bangumi','',555,'pending','{}') RETURNING id`, ids["Alpha"]).Scan(&pending); err != nil {
		t.Fatal(err)
	}
	sources := &recordingSources{queries: map[string][]string{}, search: func(_ context.Context, source, query string) ([]*metadata.SeriesMetadata, int, error) {
		b, ok := base[query]
		if !ok {
			return nil, 0, errors.New("source down")
		}
		switch source {
		case "bangumi":
			// Bangumi's adapter already puts the Chinese name in Title.
			return []*metadata.SeriesMetadata{{Title: query + " 中文", OriginalTitle: query + " 原名", Publisher: "BGM Pub", SourceID: b + 1, SourceURL: fmt.Sprintf("https://bgm.tv/subject/%d", b+1),
				SiteRating: &metadata.SiteRating{Value: 8, Scale: 10}, Authors: []metadata.SeriesAuthor{{Name: "Author A", Role: "作者"}}, Tags: []string{"动作"}, CoverURL: "https://img.example/b.jpg"}}, 1, nil
		case "anilist":
			return []*metadata.SeriesMetadata{{Title: query + " EN", Summary: "AniList summary", Publisher: "AL Pub", Status: "ongoing", SourceID: b + 11, SourceURL: fmt.Sprintf("https://anilist.co/manga/%d", b+11),
				SiteRating: &metadata.SiteRating{Value: 60, Scale: 100}, Authors: []metadata.SeriesAuthor{{Name: "Author B", Role: "作者"}, {Name: "Artist C", Role: "作画"}}}}, 1, nil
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
	cfg.Replace(&snapshot)
	issued, err := delegated.New(delegated.NewSQLStore(store.DB())).Issue(ctx, 1, delegated.Restrictions{UserID: 1, Name: "agent", LibraryIDs: []int64{lib.ID}, Capabilities: []string{delegated.MetadataWrite, delegated.Read}})
	if err != nil {
		t.Fatal(err)
	}
	client := mcp.NewClient(&mcp.Implementation{Name: "agent", Version: "1"}, nil)
	httpClient := *server.Client()
	httpClient.Transport = &bearerTransport{base: server.Client().Transport, token: issued.Token}
	session, err := client.Connect(ctx, &mcp.StreamableClientTransport{Endpoint: server.URL + "/mcp", HTTPClient: &httpClient}, &mcp.ClientSessionOptions{ProtocolVersion: "2025-11-25"})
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
	identify := func(key, name string, picks ...string) {
		t.Helper()
		var identifications []map[string]any
		for _, source := range picks {
			entry := base[name] + 1
			if source == "anilist" {
				entry = base[name] + 11
			}
			identifications = append(identifications, map[string]any{"source": source, "entry_id": fmt.Sprint(entry)})
		}
		var out submitView
		call("library_submit_identification_verdicts", map[string]any{"request_key": key, "verdicts": []map[string]any{{"series_id": ids[name], "verdict": "identify", "identifications": identifications, "reason": "title and author match"}}}, &out)
		if len(out.Results) != 1 || out.Results[0].Outcome != "accepted" {
			t.Fatalf("identify %s %+v", name, out)
		}
	}
	read := func(name string) seriesContextView {
		t.Helper()
		var v seriesContextView
		if e := json.Unmarshal(request("GET", fmt.Sprintf("/series/%d/context", ids[name]), "", 200).Body.Bytes(), &v); e != nil {
			t.Fatal(e)
		}
		return v
	}
	links := func(v seriesContextView) []string {
		var out []string
		for _, l := range v.Links {
			out = append(out, l.Name+"="+l.URL)
		}
		slices.Sort(out)
		return out
	}
	authors := func(v seriesContextView) []string {
		var out []string
		for _, a := range v.Authors {
			out = append(out, a.Name+"/"+a.Role)
		}
		slices.Sort(out)
		return out
	}
	request("POST", "/system/batch-scrape", `{}`, 200)
	waitPrefetchRuns(t, request, "completed", 1)

	// Alpha on Bangumi: the placeholder title becomes the Chinese name and stays locked; empty
	// fields fill from the only source; its tag, reported without votes, is appended; no cover follows.
	identify("alpha-1", "Alpha", "bangumi")
	alpha := read("Alpha")
	if alpha.Series.Title.String != "Alpha 中文" || !strings.Contains(alpha.Series.LockedFields.String, "title") || alpha.Series.Publisher.String != "BGM Pub" ||
		alpha.Series.Summary.String != "" || !alpha.Series.Rating.Valid || alpha.Series.Rating.Float64 != 8 || len(alpha.Tags) != 1 || alpha.Tags[0].Name != "动作" {
		t.Fatalf("alpha after bangumi %+v", alpha)
	}
	if got := authors(alpha); !slices.Equal(got, []string{"Author A/作者"}) {
		t.Fatalf("alpha authors %v", got)
	}
	if got := links(alpha); !slices.Equal(got, []string{"bangumi=https://bgm.tv/subject/101"}) {
		t.Fatalf("alpha links %v", got)
	}
	// The pending proposal is closed as superseded, distinct from rejected and applied.
	// No public read exposes a terminal proposal's status, so the distinction is read from the row.
	if r := alpha.MetadataReview.Reviews; len(r) != 0 {
		t.Fatalf("alpha still has pending proposals %+v", r)
	}
	request("POST", fmt.Sprintf("/metadata/reviews/%d/apply", pending), `{}`, 409)
	var closed string
	if err = store.DB().QueryRowContext(ctx, `SELECT status FROM metadata_reviews WHERE id=?`, pending).Scan(&closed); err != nil || closed != "superseded" {
		t.Fatalf("superseded proposal %q %v", closed, err)
	}

	// AniList arriving later, picked by the owner: summary and status fill, the publisher stays Bangumi's, links are the
	// union, authors stay with the existing set, and the formula rating is recomputed.
	// Agents only judge unprocessed series, so a later source arrives through the owner's pick.
	request("POST", fmt.Sprintf("/identification/pending/%d/confirm", ids["Alpha"]), fmt.Sprintf(`{"source":"anilist","entry_id":"%d"}`, base["Alpha"]+11), 200)
	alpha = read("Alpha")
	if alpha.Series.Summary.String != "AniList summary" || alpha.Series.Status.String != "ongoing" || alpha.Series.Publisher.String != "BGM Pub" ||
		alpha.Series.Title.String != "Alpha 中文" || alpha.Series.Rating.Float64 != 7 {
		t.Fatalf("alpha after anilist %+v", alpha.Series)
	}
	if got := links(alpha); !slices.Equal(got, []string{"anilist=https://anilist.co/manga/111", "bangumi=https://bgm.tv/subject/101"}) {
		t.Fatalf("alpha links after anilist %v", got)
	}

	// Bravo on both at once: the human title, the kept summary and the locked publisher stay;
	// Bangumi leads the authors and AniList only adds the missing role.
	identify("bravo-1", "Bravo", "anilist", "bangumi")
	bravo := read("Bravo")
	if bravo.Series.Title.String != "Bravo by hand" || bravo.Series.Summary.String != "kept summary" || bravo.Series.Publisher.String != "" ||
		bravo.Series.Status.String != "ongoing" || bravo.Series.Rating.Float64 != 7 {
		t.Fatalf("bravo %+v", bravo.Series)
	}
	if got := authors(bravo); !slices.Equal(got, []string{"Artist C/作画", "Author A/作者"}) {
		t.Fatalf("bravo authors %v", got)
	}

	// Charlie: a rating a human changed is not recomputed when another source arrives.
	identify("charlie-1", "Charlie", "bangumi")
	if _, err = store.DB().ExecContext(ctx, `UPDATE series SET rating=9.5 WHERE id=?`, ids["Charlie"]); err != nil {
		t.Fatal(err)
	}
	request("POST", fmt.Sprintf("/identification/pending/%d/confirm", ids["Charlie"]), fmt.Sprintf(`{"source":"anilist","entry_id":"%d"}`, base["Charlie"]+11), 200)
	if c := read("Charlie"); c.Series.Rating.Float64 != 9.5 {
		t.Fatalf("human rating recomputed %+v", c.Series)
	}

	// The receipts are the ordinary ones: listed for the series and undoable.
	var page struct {
		Operations []struct {
			ID      string `json:"id"`
			Outcome string `json:"outcome"`
			Kind    string `json:"kind"`
		} `json:"operations"`
	}
	call("library_list_metadata_operations", map[string]any{"series_id": ids["Bravo"]}, &page)
	if len(page.Operations) != 1 || page.Operations[0].Outcome != "changed" {
		t.Fatalf("bravo receipts %+v", page)
	}
	var undone struct {
		Outcome string `json:"outcome"`
	}
	call("library_undo_metadata_operation", map[string]any{"request_key": "undo-bravo", "operation_id": page.Operations[0].ID}, &undone)
	bravo = read("Bravo")
	if undone.Outcome != "changed" || bravo.Series.Status.String != "" || bravo.Series.Rating.Valid || len(bravo.Authors) != 0 || len(bravo.Links) != 0 || bravo.Series.Title.String != "Bravo by hand" {
		t.Fatalf("bravo after undo %s %+v", undone.Outcome, bravo)
	}
	// Undoing the placeholder replacement restores the directory-name title under its lock.
	call("library_list_metadata_operations", map[string]any{"series_id": ids["Alpha"]}, &page)
	if len(page.Operations) != 2 {
		t.Fatalf("alpha receipts %+v", page)
	}
	// The AniList supplementation came from the owner's pick, so the owner undoes it on the web.
	request("POST", "/mcp/operations/"+page.Operations[0].ID+"/undo", `{"request_key":"undo-alpha-2"}`, 200)
	call("library_undo_metadata_operation", map[string]any{"request_key": "undo-alpha-1", "operation_id": page.Operations[1].ID}, &undone)
	if a := read("Alpha"); undone.Outcome != "changed" || a.Series.Title.String != "Alpha" || !strings.Contains(a.Series.LockedFields.String, "title") {
		t.Fatalf("alpha after undo %s %+v", undone.Outcome, a.Series)
	}
}

// After the upgrade, proposals decided on the old review page still feed identification:
// applying one confirms its source for a human, rejecting one excludes its entry.
func TestProposalDecisionsFeedIdentification(t *testing.T) {
	ctx := t.Context()
	store, cfg := fixture(t)
	root := t.TempDir()
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Comics", Path: root, ScanMode: "none", ScanFormats: "cbz"})
	if err != nil {
		t.Fatal(err)
	}
	applied, err := store.CreateSeries(ctx, database.CreateSeriesParams{LibraryID: lib.ID, Name: "Applied", Path: filepath.Join(root, "Applied")})
	if err != nil {
		t.Fatal(err)
	}
	rejected, err := store.CreateSeries(ctx, database.CreateSeriesParams{LibraryID: lib.ID, Name: "Rejected", Path: filepath.Join(root, "Rejected")})
	if err != nil {
		t.Fatal(err)
	}
	process, err := bootstrap.Open(ctx, store, cfg, bootstrap.Options{})
	if err != nil {
		t.Fatal(err)
	}
	defer process.Close()
	request := sourceHTTP(t, process)
	proposalFor := func(series int64, sourceID int) int64 {
		t.Helper()
		var id int64
		if e := store.DB().QueryRowContext(ctx, `INSERT INTO metadata_reviews(series_id,provider,source_url,source_id,status,raw_payload) VALUES(?,'Bangumi','',?,'pending','{"Title":"来源标题"}') RETURNING id`, series, sourceID).Scan(&id); e != nil {
			t.Fatal(e)
		}
		if _, e := store.DB().ExecContext(ctx, `INSERT INTO metadata_review_fields(review_id,field_name,current_value,proposed_value,source) VALUES(?,'summary','','来源简介','Bangumi')`, id); e != nil {
			t.Fatal(e)
		}
		return id
	}
	request("POST", fmt.Sprintf("/metadata/reviews/%d/apply", proposalFor(applied.ID, 42)), `{}`, 200)
	request("POST", fmt.Sprintf("/metadata/reviews/%d/reject", proposalFor(rejected.ID, 43)), `{}`, 200)
	view := func(id int64) identificationView {
		t.Helper()
		var v identificationView
		if e := json.Unmarshal(request("GET", fmt.Sprintf("/series/%d/identification", id), "", 200).Body.Bytes(), &v); e != nil {
			t.Fatal(e)
		}
		return v
	}
	if v := view(applied.ID); v.Status != "identified" || len(v.Identifications) != 1 || v.Identifications[0].Source != "bangumi" || v.Identifications[0].EntryID != "42" || v.Identifications[0].Confirmer != "human" {
		t.Fatalf("applied proposal %+v", v)
	}
	if v := view(rejected.ID); v.Status != "unprocessed" || len(v.ExcludedCandidates) != 1 || v.ExcludedCandidates[0].Source != "bangumi" || v.ExcludedCandidates[0].EntryID != "43" {
		t.Fatalf("rejected proposal %+v", v)
	}
}
