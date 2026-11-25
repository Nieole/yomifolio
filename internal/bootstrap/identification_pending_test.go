package bootstrap_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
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

type pendingPageView struct {
	Items []pendingItemView `json:"items"`
	Total int               `json:"total"`
}

type pendingItemView struct {
	SeriesID      int64  `json:"series_id"`
	Name          string `json:"name"`
	Status        string `json:"status"`
	RecheckReason string `json:"recheck_reason"`
	Reports       []struct {
		ID       int64  `json:"id"`
		Category string `json:"category"`
		Blocks   bool   `json:"blocks_identification"`
		Reason   string `json:"reason"`
	} `json:"reports"`
	Evidence *struct {
		Sources []struct {
			Source     string `json:"source"`
			Candidates []struct {
				EntryID string `json:"entry_id"`
			} `json:"candidates"`
		} `json:"sources"`
	} `json:"evidence"`
}

type pendingOutcomeView struct {
	SeriesID int64            `json:"series_id"`
	Status   string           `json:"status"`
	Item     *pendingItemView `json:"item"`
	Error    string           `json:"error"`
}

func (v pendingItemView) candidates(source string) []string {
	var out []string
	if v.Evidence == nil {
		return nil
	}
	for _, s := range v.Evidence.Sources {
		if s.Source == source {
			for _, c := range s.Candidates {
				out = append(out, c.EntryID)
			}
		}
	}
	return out
}

// The owner's pending page lists identification reports, rechecks and notes with their evidence,
// and every action on it changes the series' identification the way the owner meant.
func TestOwnerPendingPage(t *testing.T) {
	ctx := t.Context()
	store, cfg := fixture(t)
	root := t.TempDir()
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Comics", Path: root, ScanMode: "none", ScanFormats: "cbz"})
	if err != nil {
		t.Fatal(err)
	}
	ids := map[string]int64{}
	base := map[string]int{}
	for i, name := range []string{"Alpha", "Bravo", "Charlie", "Delta"} {
		s, e := store.CreateSeries(ctx, database.CreateSeriesParams{LibraryID: lib.ID, Name: name, Path: filepath.Join(root, name)})
		if e != nil {
			t.Fatal(e)
		}
		ids[name], base[name] = s.ID, (i+1)*100
		if _, e = store.DB().ExecContext(ctx, `UPDATE series SET title=name, locked_fields='title' WHERE id=?`, s.ID); e != nil {
			t.Fatal(e)
		}
	}
	sources := &recordingSources{queries: map[string][]string{}, search: func(_ context.Context, source, query string) ([]*metadata.SeriesMetadata, int, error) {
		b, ok := base[query]
		if !ok || source != "bangumi" && source != "anilist" {
			return nil, 0, errors.New("source down")
		}
		if source == "anilist" {
			return []*metadata.SeriesMetadata{{Title: query + " EN", SourceID: b + 11, SourceURL: fmt.Sprintf("https://anilist.co/manga/%d", b+11)}}, 1, nil
		}
		return []*metadata.SeriesMetadata{
			{Title: query + " 中文", Publisher: "BGM Pub", SourceID: b + 1, SourceURL: fmt.Sprintf("https://bgm.tv/subject/%d", b+1)},
			{Title: query + " 外传", SourceID: b + 2, SourceURL: fmt.Sprintf("https://bgm.tv/subject/%d", b+2)},
		}, 2, nil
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
	submit := func(key string, verdicts ...map[string]any) {
		t.Helper()
		res, e := session.CallTool(ctx, &mcp.CallToolParams{Name: "library_submit_identification_verdicts", Arguments: map[string]any{"request_key": key, "verdicts": verdicts}})
		if e != nil || res.IsError {
			t.Fatalf("submit %+v %v", res, e)
		}
		var out submitView
		if e = json.Unmarshal([]byte(res.Content[0].(*mcp.TextContent).Text), &out); e != nil {
			t.Fatal(e)
		}
		for _, r := range out.Results {
			if r.Outcome != "accepted" {
				t.Fatalf("verdict %+v", out)
			}
		}
	}
	report := func(name, category string) map[string]any {
		return map[string]any{"series_id": ids[name], "verdict": "report", "category": category, "reason": name + " needs a human: " + category}
	}
	list := func(query string) pendingPageView {
		t.Helper()
		var v pendingPageView
		if e := json.Unmarshal(request("GET", "/identification/pending"+query, "", 200).Body.Bytes(), &v); e != nil {
			t.Fatal(e)
		}
		return v
	}
	names := func(v pendingPageView) []string {
		var out []string
		for _, it := range v.Items {
			out = append(out, it.Name)
		}
		return out
	}
	act := func(method, path, body string, status int) pendingOutcomeView {
		t.Helper()
		var v pendingOutcomeView
		if e := json.Unmarshal(request(method, path, body, status).Body.Bytes(), &v); e != nil {
			t.Fatal(e)
		}
		return v
	}
	identification := func(name string) seriesIdentificationView {
		t.Helper()
		var v seriesIdentificationView
		if e := json.Unmarshal(request("GET", fmt.Sprintf("/series/%d/identification", ids[name]), "", 200).Body.Bytes(), &v); e != nil {
			t.Fatal(e)
		}
		return v
	}

	request("POST", "/system/batch-scrape", `{}`, 200)
	waitPrefetchRuns(t, request, "completed", 1)
	submit("reports", report("Alpha", "ambiguous_candidates"), report("Bravo", "uncertain_edition"), report("Charlie", "suspected_unlisted"),
		map[string]any{"series_id": ids["Delta"], "verdict": "identify", "identifications": []map[string]any{{"source": "bangumi", "entry_id": "401"}}, "reason": "title matches"})
	// A note on an identified series goes through the report tool; verdicts are for unprocessed series.
	if res, e := session.CallTool(ctx, &mcp.CallToolParams{Name: "library_report_series_issue", Arguments: map[string]any{"series_id": ids["Delta"], "category": "tag_problem", "reason": "Delta needs a human: tag_problem"}}); e != nil || res.IsError {
		t.Fatalf("note %+v %v", res, e)
	}

	// The page lists the three identification reports and the note, with evidence and the agent's reason.
	all := list("")
	if all.Total != 4 || !slices.Equal(names(all), []string{"Alpha", "Bravo", "Charlie", "Delta"}) {
		t.Fatalf("pending page %+v", all)
	}
	bravo := all.Items[1]
	if bravo.Status != "needs_human" || len(bravo.Reports) != 1 || bravo.Reports[0].Reason != "Bravo needs a human: uncertain_edition" ||
		!slices.Equal(bravo.candidates("bangumi"), []string{"201", "202"}) {
		t.Fatalf("bravo item %+v", bravo)
	}
	delta := all.Items[3]
	if delta.Status != "identified" || len(delta.Reports) != 1 || delta.Reports[0].Blocks || delta.Reports[0].Category != "tag_problem" {
		t.Fatalf("delta note %+v", delta)
	}
	if v := list("?category=tag_problem"); v.Total != 1 || !slices.Equal(names(v), []string{"Delta"}) {
		t.Fatalf("filtered %+v", v)
	}
	if v := list("?page=2&page_size=3"); v.Total != 4 || !slices.Equal(names(v), []string{"Delta"}) {
		t.Fatalf("second page %+v", v)
	}
	request("GET", "/identification/pending?category=bogus", "", 400)

	// Picking a candidate records a human identification, supplements the series, and leaves the page.
	picked := act("POST", fmt.Sprintf("/identification/pending/%d/confirm", ids["Bravo"]), `{"source":"bangumi","entry_id":"201"}`, 200)
	if picked.Status != "identified" || picked.Item != nil {
		t.Fatalf("pick %+v", picked)
	}
	if v := identification("Bravo"); len(v.Identifications) != 1 || v.Identifications[0].Confirmer != "human" || v.Identifications[0].EntryID != "201" {
		t.Fatalf("bravo identification %+v", v)
	}
	var title, publisher string
	if err = store.DB().QueryRowContext(ctx, `SELECT title, COALESCE(publisher,'') FROM series WHERE id=?`, ids["Bravo"]).Scan(&title, &publisher); err != nil || title != "Bravo 中文" || publisher != "BGM Pub" {
		t.Fatalf("bravo supplemented %q %q %v", title, publisher, err)
	}

	// A challenged human identification puts Bravo up for recheck; the page lists it under
	// needs_recheck, and picking the candidate again resolves the recheck and the challenge.
	if res, e := session.CallTool(ctx, &mcp.CallToolParams{Name: "library_report_series_issue", Arguments: map[string]any{"series_id": ids["Bravo"], "category": "challenged_human_identification", "reason": "volume count fits entry 202"}}); e != nil || res.IsError {
		t.Fatalf("challenge %+v %v", res, e)
	}
	recheck := list("?category=needs_recheck")
	if !slices.Equal(names(recheck), []string{"Bravo"}) || recheck.Items[0].Status != "needs_recheck" || !strings.Contains(recheck.Items[0].RecheckReason, "volume count fits entry 202") {
		t.Fatalf("recheck page %+v", recheck)
	}
	if v := list("?category=challenged_human_identification"); !slices.Equal(names(v), []string{"Bravo"}) {
		t.Fatalf("challenge filter %+v", v)
	}
	resolved := act("POST", fmt.Sprintf("/identification/pending/%d/confirm", ids["Bravo"]), `{"source":"bangumi","entry_id":"201"}`, 200)
	if resolved.Status != "identified" || resolved.Item != nil {
		t.Fatalf("resolve recheck %+v", resolved)
	}

	// Vetoing a candidate excludes it: it leaves the evidence and cannot be picked any more.
	vetoed := act("POST", fmt.Sprintf("/identification/pending/%d/exclude", ids["Charlie"]), `{"source":"bangumi","entry_id":"301"}`, 200)
	if vetoed.Item == nil || !slices.Equal(vetoed.Item.candidates("bangumi"), []string{"302"}) {
		t.Fatalf("veto %+v", vetoed)
	}
	if v := identification("Charlie"); len(v.ExcludedCandidates) != 1 || v.ExcludedCandidates[0].EntryID != "301" {
		t.Fatalf("charlie excluded %+v", v)
	}
	conflict := act("POST", fmt.Sprintf("/identification/pending/%d/confirm", ids["Charlie"]), `{"source":"bangumi","entry_id":"301"}`, 409)
	if conflict.Error == "" || conflict.Item == nil || conflict.Item.Status != "needs_human" {
		t.Fatalf("pick excluded %+v", conflict)
	}

	// Not found records the sources that were searched and leaves the page.
	gone := act("POST", fmt.Sprintf("/identification/pending/%d/not-found", ids["Charlie"]), `{}`, 200)
	if gone.Status != "not_found" || gone.Item != nil {
		t.Fatalf("not found %+v", gone)
	}
	if v := identification("Charlie"); !slices.Equal(v.NotFoundSources, []string{"anilist", "bangumi"}) {
		t.Fatalf("charlie searched %+v", v)
	}

	// Closing a note leaves the identification alone; an identification report is not a note.
	closed := act("POST", fmt.Sprintf("/identification/notes/%d/close", delta.Reports[0].ID), `{}`, 200)
	if closed.Status != "identified" || closed.Item != nil {
		t.Fatalf("close note %+v", closed)
	}
	request("POST", fmt.Sprintf("/identification/notes/%d/close", all.Items[0].Reports[0].ID), `{}`, 409)

	// Owner review (reused) takes Alpha off the page.
	request("PUT", fmt.Sprintf("/series/%d/identification/owner-review", ids["Alpha"]), "", 200)
	if v := list(""); v.Total != 0 {
		t.Fatalf("page after handling %+v", v)
	}
	act("POST", fmt.Sprintf("/identification/pending/%d/confirm", ids["Alpha"]), `{"source":"bangumi","entry_id":"101"}`, 409)
	act("POST", fmt.Sprintf("/identification/pending/%d/exclude", ids["Alpha"]), `{"source":"bangumi","entry_id":"101"}`, 409)

	// Every pending-page route is the administrator's.
	admin, err := store.GetUserByUsername(ctx, "admin")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.CreateUser(ctx, database.CreateUserParams{Username: "reader", PasswordHash: admin.PasswordHash, Role: database.RoleRegular}); err != nil {
		t.Fatal(err)
	}
	login := httptest.NewRecorder()
	router.ServeHTTP(login, httptest.NewRequest("POST", "/api/auth/login", strings.NewReader(`{"username":"reader","password":"correct horse battery staple"}`)))
	var readerSession struct {
		CSRF string `json:"csrf_token"`
	}
	if err = json.Unmarshal(login.Body.Bytes(), &readerSession); err != nil || login.Code != 200 {
		t.Fatalf("reader login %d %s", login.Code, login.Body)
	}
	for _, r := range [][2]string{
		{"GET", "/api/identification/pending"},
		{"POST", fmt.Sprintf("/api/identification/pending/%d/confirm", ids["Alpha"])},
		{"POST", fmt.Sprintf("/api/identification/pending/%d/exclude", ids["Alpha"])},
		{"POST", fmt.Sprintf("/api/identification/pending/%d/not-found", ids["Alpha"])},
		{"POST", fmt.Sprintf("/api/identification/notes/%d/close", delta.Reports[0].ID)},
	} {
		req := httptest.NewRequest(r[0], r[1], strings.NewReader(`{"source":"bangumi","entry_id":"101"}`))
		req.AddCookie(login.Result().Cookies()[0])
		req.Header.Set("X-CSRF-Token", readerSession.CSRF)
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Fatalf("reader %s %s: %d %s", r[0], r[1], rec.Code, rec.Body)
		}
	}
}

type seriesIdentificationView struct {
	Status          string   `json:"status"`
	NotFoundSources []string `json:"not_found_sources"`
	Identifications []struct {
		EntryID   string `json:"entry_id"`
		Confirmer string `json:"confirmer"`
	} `json:"identifications"`
	ExcludedCandidates []struct {
		EntryID string `json:"entry_id"`
	} `json:"excluded_candidates"`
}
