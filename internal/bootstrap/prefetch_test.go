package bootstrap_test

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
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

// recordingSources is a catalog source double that records every search term per source.
type recordingSources struct {
	mu      sync.Mutex
	queries map[string][]string
	search  func(ctx context.Context, source, query string) ([]*metadata.SeriesMetadata, int, error)
}

func (r *recordingSources) provider(_ config.Config, name string) metadata.Provider {
	return &controlledSource{search: func(ctx context.Context, query string, limit, offset int) ([]*metadata.SeriesMetadata, int, error) {
		r.mu.Lock()
		r.queries[name] = append(r.queries[name], query)
		r.mu.Unlock()
		results, total, err := r.search(ctx, name, query)
		if len(results) > limit {
			results = results[:limit]
		}
		return results, total, err
	}}
}

func (r *recordingSources) seen(name string) []string {
	r.mu.Lock()
	defer r.mu.Unlock()
	return slices.Clone(r.queries[name])
}

// writeComicArchive writes a cbz holding one page and, when info is non-empty, a ComicInfo.xml.
func writeComicArchive(t *testing.T, path, info string) int64 {
	t.Helper()
	var archive bytes.Buffer
	z := zip.NewWriter(&archive)
	if info != "" {
		w, err := z.Create("ComicInfo.xml")
		if err != nil {
			t.Fatal(err)
		}
		_, _ = w.Write([]byte(info))
	}
	page, err := z.Create("01.png")
	if err != nil {
		t.Fatal(err)
	}
	_, _ = page.Write([]byte("not really a png"))
	if err = z.Close(); err != nil {
		t.Fatal(err)
	}
	if err = os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(path, archive.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}
	return int64(archive.Len())
}

type evidenceView struct {
	SeriesID  int64    `json:"series_id"`
	FetchedAt string   `json:"fetched_at"`
	Queries   []string `json:"queries"`
	Local     struct {
		DirectoryName   string   `json:"directory_name"`
		BookCount       int      `json:"book_count"`
		FileNames       []string `json:"file_names"`
		ComicInfoSeries string   `json:"comicinfo_series"`
		ComicInfoWriter string   `json:"comicinfo_writer"`
		ComicInfoYear   int      `json:"comicinfo_year"`
	} `json:"local"`
	Sources []struct {
		Source     string `json:"source"`
		Status     string `json:"status"`
		Candidates []struct {
			EntryID       string   `json:"entry_id"`
			CoverURL      string   `json:"cover_url"`
			Title         string   `json:"title"`
			OriginalTitle string   `json:"original_title"`
			Authors       []string `json:"authors"`
			Year          int      `json:"year"`
			Volumes       int      `json:"volumes"`
			Summary       string   `json:"summary"`
			Signals       struct {
				TitleMatches  bool   `json:"title_matches"`
				AuthorMatch   string `json:"author_match"`
				SourceVolumes int    `json:"source_volumes"`
				LocalBooks    int    `json:"local_books"`
			} `json:"signals"`
		} `json:"candidates"`
	} `json:"sources"`
}

// The library batch-scrape entry starts a prefetch run that searches catalog sources only for
// unprocessed series, builds a text evidence packet per series, isolates a failing source, drops
// excluded candidates, and reports ready/pending counts in identification progress.
func TestPrefetchBuildsEvidencePacketsForUnprocessedSeries(t *testing.T) {
	ctx := t.Context()
	store, cfg := fixture(t)
	root := t.TempDir()
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Comics", Path: root, ScanMode: "none", ScanFormats: "cbz"})
	if err != nil {
		t.Fatal(err)
	}
	ids := map[string]int64{}
	for _, name := range []string{"[某汉化组] Foo Bar Vol.01-05 [Digital]", "Identified Work", "Reviewed Work"} {
		s, e := store.CreateSeries(ctx, database.CreateSeriesParams{LibraryID: lib.ID, Name: name, Path: filepath.Join(root, name)})
		if e != nil {
			t.Fatal(e)
		}
		ids[name] = s.ID
	}
	target := ids["[某汉化组] Foo Bar Vol.01-05 [Digital]"]
	// A legacy encoding declaration is common in CJK archives; every ComicInfo field must survive it.
	info := `<?xml version="1.0" encoding="GBK"?><ComicInfo><Series>Foo Bar</Series><Writer>Ken Akamatsu</Writer><Year>2001</Year></ComicInfo>`
	for i, file := range []string{"Foo Bar v01.cbz", "Foo Bar v02.cbz"} {
		path := filepath.Join(root, "[某汉化组] Foo Bar Vol.01-05 [Digital]", file)
		content := ""
		if i == 0 {
			content = info
		}
		size := writeComicArchive(t, path, content)
		if _, err = store.CreateBook(ctx, database.CreateBookParams{LibraryID: lib.ID, SeriesID: target, Name: file, Path: path, Size: size, PageCount: 1, FileModifiedAt: time.Now()}); err != nil {
			t.Fatal(err)
		}
	}
	for _, h := range []struct {
		series   int64
		provider string
		sourceID int64
		status   string
	}{
		{ids["Identified Work"], "Bangumi", 9, "applied"},
		{target, "AniList", 77, "rejected"},
	} {
		if _, err = store.DB().ExecContext(ctx, `INSERT INTO metadata_reviews(series_id,provider,source_url,source_id,status,raw_payload,applied_at) VALUES(?,?,'',?,?,'{}',CASE WHEN ?='applied' THEN CURRENT_TIMESTAMP END)`, h.series, h.provider, h.sourceID, h.status, h.status); err != nil {
			t.Fatal(err)
		}
	}
	sources := &recordingSources{queries: map[string][]string{}, search: func(_ context.Context, source, query string) ([]*metadata.SeriesMetadata, int, error) {
		switch source {
		case "bangumi":
			return []*metadata.SeriesMetadata{
				{Title: "Foo Bar", OriginalTitle: "フーバー", Authors: []metadata.SeriesAuthor{{Name: "Ken Akamatsu", Role: "作者"}}, ReleaseDate: "2001-04-01", VolumeCount: 5, Summary: strings.Repeat("あ", 400), SourceID: 101, CoverURL: "https://img.example/101.jpg"},
				{Title: "Foo Bar Gaiden", Authors: []metadata.SeriesAuthor{{Name: "Someone Else"}}, SourceID: 102},
				{Title: "Other", SourceID: 103},
				{Title: "Fourth", SourceID: 104},
			}, 4, nil
		case "anilist":
			return []*metadata.SeriesMetadata{{Title: "Foo Bar", SourceID: 77}, {Title: "Foo Bar (Remake)", SourceID: 78}}, 2, nil
		case "mangadex":
			return nil, 0, errors.New("mangadex is down")
		}
		return nil, 0, fmt.Errorf("unexpected source %q", source)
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
	request("PUT", fmt.Sprintf("/series/%d/identification/owner-review", ids["Reviewed Work"]), "", 200)

	progress := prefetchProgressReader(t, ctx, store, cfg, server, lib.ID)
	if got := progress(); got != "ready=0 pending=1" {
		t.Fatalf("progress before prefetch: %s", got)
	}
	request("GET", fmt.Sprintf("/series/%d/identification/evidence", target), "", 404)

	request("POST", fmt.Sprintf("/libraries/%d/scrape", lib.ID), `{"provider":"bangumi"}`, 200)
	waitPrefetchRuns(t, request, "completed", 1)

	// Search terms: cleaned directory name, then the ComicInfo series name and author.
	want := []string{"Foo Bar", "Foo Bar Ken Akamatsu"}
	for _, source := range []string{"bangumi", "anilist", "mangadex"} {
		if got := sources.seen(source); !slices.Equal(got, want) {
			t.Fatalf("%s queries %q, want %q", source, got, want)
		}
	}
	for _, source := range []string{"myanimelist", "comicvine"} {
		if got := sources.seen(source); len(got) != 0 {
			t.Fatalf("unconfigured source %s searched: %q", source, got)
		}
	}

	var packet evidenceView
	if err = json.Unmarshal(request("GET", fmt.Sprintf("/series/%d/identification/evidence", target), "", 200).Body.Bytes(), &packet); err != nil {
		t.Fatal(err)
	}
	if packet.FetchedAt == "" || !slices.Equal(packet.Queries, want) {
		t.Fatalf("packet header %+v", packet)
	}
	local := packet.Local
	if local.DirectoryName != "[某汉化组] Foo Bar Vol.01-05 [Digital]" || local.BookCount != 2 || !slices.Equal(local.FileNames, []string{"Foo Bar v01.cbz", "Foo Bar v02.cbz"}) ||
		local.ComicInfoSeries != "Foo Bar" || local.ComicInfoWriter != "Ken Akamatsu" || local.ComicInfoYear != 2001 {
		t.Fatalf("local clues %+v", local)
	}
	bySource := map[string]int{}
	for i, s := range packet.Sources {
		bySource[s.Source] = i
	}
	if len(packet.Sources) != 3 {
		t.Fatalf("sources %+v", packet.Sources)
	}
	bangumi := packet.Sources[bySource["bangumi"]]
	if bangumi.Status != "available" || len(bangumi.Candidates) != 3 {
		t.Fatalf("bangumi %+v", bangumi)
	}
	first := bangumi.Candidates[0]
	if first.EntryID != "101" || first.CoverURL != "https://img.example/101.jpg" || first.Title != "Foo Bar" || first.OriginalTitle != "フーバー" ||
		!slices.Equal(first.Authors, []string{"Ken Akamatsu"}) || first.Year != 2001 || first.Volumes != 5 || len([]rune(first.Summary)) >= 400 ||
		!first.Signals.TitleMatches || first.Signals.AuthorMatch != "matches" || first.Signals.SourceVolumes != 5 || first.Signals.LocalBooks != 2 {
		t.Fatalf("first candidate %+v", first)
	}
	if second := bangumi.Candidates[1]; second.Signals.TitleMatches || second.Signals.AuthorMatch != "differs" {
		t.Fatalf("second candidate signals %+v", second.Signals)
	}
	anilist := packet.Sources[bySource["anilist"]]
	if anilist.Status != "available" || len(anilist.Candidates) != 1 || anilist.Candidates[0].EntryID != "78" {
		t.Fatalf("excluded candidate leaked or anilist lost: %+v", anilist)
	}
	if mangadex := packet.Sources[bySource["mangadex"]]; mangadex.Status != "unavailable" || len(mangadex.Candidates) != 0 {
		t.Fatalf("mangadex %+v", mangadex)
	}
	for _, name := range []string{"Identified Work", "Reviewed Work"} {
		request("GET", fmt.Sprintf("/series/%d/identification/evidence", ids[name]), "", 404)
	}
	if got := progress(); got != "ready=1 pending=0" {
		t.Fatalf("progress after prefetch: %s", got)
	}
	// The old batch scrape queued first-result proposals; prefetch queues none.
	if reviews := request("GET", "/metadata/reviews", "", 200).Body.String(); strings.Contains(reviews, "Foo Bar") {
		t.Fatalf("batch scrape still queues proposals: %s", reviews)
	}

	// Starting again finds nothing left to fetch, so no run is created; an unknown library is 404.
	before := len(sources.seen("bangumi"))
	request("POST", "/system/batch-scrape", `{}`, 200)
	request("POST", "/libraries/999999/scrape", `{}`, 404)
	if runs := prefetchRuns(t, request); len(runs) != 1 {
		t.Fatalf("runs after nothing-pending start: %+v", runs)
	}
	if after := len(sources.seen("bangumi")); after != before {
		t.Fatalf("re-run searched again: %d -> %d", before, after)
	}
}

// Search terms come from the directory name with its noise removed; a name that is all
// brackets falls back to its longest bracketed part, and a title's own trailing number stays.
func TestPrefetchSearchTermsFromDirectoryNames(t *testing.T) {
	ctx := t.Context()
	store, cfg := fixture(t)
	root := t.TempDir()
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Comics", Path: root, ScanMode: "none", ScanFormats: "cbz"})
	if err != nil {
		t.Fatal(err)
	}
	names := map[string]string{
		"[汉化组][Baz Qux][全5卷]":          "Baz Qux",
		"Mob Psycho 100":               "Mob Psycho 100",
		"Hunter x Hunter 01-12":        "Hunter x Hunter",
		"進撃の巨人 第1-34巻 (完)":             "進撃の巨人",
		"【某组】One_Piece v001 [Digital]": "One Piece",
	}
	for name := range names {
		if _, err = store.CreateSeries(ctx, database.CreateSeriesParams{LibraryID: lib.ID, Name: name, Path: filepath.Join(root, name)}); err != nil {
			t.Fatal(err)
		}
	}
	sources := &recordingSources{queries: map[string][]string{}, search: func(context.Context, string, string) ([]*metadata.SeriesMetadata, int, error) {
		return nil, 0, nil
	}}
	process, err := bootstrap.Open(ctx, store, cfg, bootstrap.Options{Sources: api.ExternalSources{Metadata: sources.provider, Unthrottled: true}})
	if err != nil {
		t.Fatal(err)
	}
	defer process.Close()
	request := sourceHTTP(t, process)
	request("POST", "/system/batch-scrape", `{}`, 200)
	waitPrefetchRuns(t, request, "completed", 1)
	got := sources.seen("bangumi")
	slices.Sort(got)
	var want []string
	for _, q := range names {
		want = append(want, q)
	}
	slices.Sort(want)
	if !slices.Equal(got, want) {
		t.Fatalf("queries %q, want %q", got, want)
	}
}

// Cancelling a prefetch keeps the packets already built; starting again only fetches the rest.
func TestPrefetchResumesFromSeriesWithoutPacket(t *testing.T) {
	ctx := t.Context()
	store, cfg := fixture(t)
	root := t.TempDir()
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Comics", Path: root, ScanMode: "none", ScanFormats: "cbz"})
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"Alpha", "Beta"} {
		if _, err = store.CreateSeries(ctx, database.CreateSeriesParams{LibraryID: lib.ID, Name: name, Path: filepath.Join(root, name)}); err != nil {
			t.Fatal(err)
		}
	}
	entered, release := make(chan struct{}, 8), make(chan struct{})
	var blockOnce sync.Once
	sources := &recordingSources{queries: map[string][]string{}, search: func(ctx context.Context, source, query string) ([]*metadata.SeriesMetadata, int, error) {
		if query == "Beta" && source == "bangumi" {
			blocking := false
			blockOnce.Do(func() { blocking = true })
			if blocking {
				entered <- struct{}{}
				select {
				case <-release:
				case <-ctx.Done():
					return nil, 0, ctx.Err()
				}
			}
		}
		return []*metadata.SeriesMetadata{{Title: query, SourceID: 1}}, 1, nil
	}}
	process, err := bootstrap.Open(ctx, store, cfg, bootstrap.Options{Sources: api.ExternalSources{Metadata: sources.provider, Unthrottled: true}})
	if err != nil {
		t.Fatal(err)
	}
	defer process.Close()
	request := sourceHTTP(t, process)
	request("POST", "/system/batch-scrape", `{}`, 200)
	select {
	case <-entered:
	case <-time.After(5 * time.Second):
		t.Fatal("prefetch never reached the second series")
	}
	runs := prefetchRuns(t, request)
	if len(runs) != 1 || runs[0].Status != "running" || !runs[0].CanPause || !runs[0].CanCancel {
		t.Fatalf("prefetch run %+v", runs)
	}
	request("POST", "/system/runs/"+strconv.FormatInt(runs[0].RunID, 10)+"/cancel", "", 202)
	waitPrefetchRuns(t, request, "cancelled", 1)
	close(release)

	alphaBefore := countQuery(sources.seen("bangumi"), "Alpha")
	request("POST", fmt.Sprintf("/libraries/%d/scrape", lib.ID), `{}`, 200)
	waitPrefetchRuns(t, request, "completed", 1)
	if got := countQuery(sources.seen("bangumi"), "Alpha"); got != alphaBefore || alphaBefore != 1 {
		t.Fatalf("Alpha searched %d times before, %d after", alphaBefore, got)
	}
	if got := countQuery(sources.seen("bangumi"), "Beta"); got != 2 {
		t.Fatalf("Beta searched %d times", got)
	}
}

func countQuery(queries []string, q string) int {
	n := 0
	for _, v := range queries {
		if v == q {
			n++
		}
	}
	return n
}

type prefetchRun struct {
	RunID     int64  `json:"run_id"`
	Status    string `json:"status"`
	CanPause  bool   `json:"can_pause"`
	CanCancel bool   `json:"can_cancel"`
}

func prefetchRuns(t *testing.T, request func(string, string, string, int) *httptest.ResponseRecorder) []prefetchRun {
	t.Helper()
	var runs []prefetchRun
	if err := json.Unmarshal(request("GET", "/system/tasks?type=identification_prefetch", "", 200).Body.Bytes(), &runs); err != nil {
		t.Fatal(err)
	}
	return runs
}

// waitPrefetchRuns polls the task center until n prefetch runs have reached status.
func waitPrefetchRuns(t *testing.T, request func(string, string, string, int) *httptest.ResponseRecorder, status string, n int) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for {
		runs := prefetchRuns(t, request)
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
			t.Fatalf("waiting for %d %s prefetch runs: %+v", n, status, runs)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

// prefetchProgressReader reads the prefetch part of identification progress through MCP.
func prefetchProgressReader(t *testing.T, ctx context.Context, store database.Store, cfg *config.Manager, server *httptest.Server, libraryID int64) func() string {
	t.Helper()
	snapshot := cfg.Snapshot()
	snapshot.MCP.PublicURL = server.URL
	snapshot.MCP.AllowLANHTTP = true
	cfg.Replace(&snapshot)
	issued, err := delegated.New(delegated.NewSQLStore(store.DB())).Issue(ctx, 1, delegated.Restrictions{UserID: 1, Name: "progress", LibraryIDs: []int64{libraryID}, Capabilities: []string{delegated.Read}})
	if err != nil {
		t.Fatal(err)
	}
	return func() string {
		t.Helper()
		client := mcp.NewClient(&mcp.Implementation{Name: "progress", Version: "1"}, nil)
		httpClient := *server.Client()
		httpClient.Transport = &bearerTransport{base: server.Client().Transport, token: issued.Token}
		session, e := client.Connect(ctx, &mcp.StreamableClientTransport{Endpoint: server.URL + "/mcp", HTTPClient: &httpClient}, &mcp.ClientSessionOptions{ProtocolVersion: "2025-11-25"})
		if e != nil {
			t.Fatal(e)
		}
		defer session.Close()
		call, e := session.CallTool(ctx, &mcp.CallToolParams{Name: "library_get_identification_progress", Arguments: map[string]any{}})
		if e != nil || call.IsError {
			t.Fatalf("progress %+v %v", call, e)
		}
		var payload struct {
			Prefetch struct {
				Ready   int `json:"ready"`
				Pending int `json:"pending"`
			} `json:"prefetch"`
		}
		for _, block := range call.Content {
			if text, ok := block.(*mcp.TextContent); ok {
				_ = json.Unmarshal([]byte(text.Text), &payload)
			}
		}
		return fmt.Sprintf("ready=%d pending=%d", payload.Prefetch.Ready, payload.Prefetch.Pending)
	}
}
