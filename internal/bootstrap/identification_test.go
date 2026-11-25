package bootstrap_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strconv"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"yomifolio/internal/application/delegated"
	"yomifolio/internal/bootstrap"
	"yomifolio/internal/database"
)

type identificationView struct {
	SeriesID        int64    `json:"series_id"`
	Status          string   `json:"status"`
	OwnerReviewedAt string   `json:"owner_reviewed_at"`
	NotFoundSources []string `json:"not_found_sources"`
	Identifications []struct {
		Source       string   `json:"source"`
		EntryID      string   `json:"entry_id"`
		EntryURL     string   `json:"entry_url"`
		SourceTitle  string   `json:"source_title"`
		OriginalName string   `json:"original_name"`
		Aliases      []string `json:"aliases"`
		Confirmer    string   `json:"confirmer"`
		ConfirmedAt  string   `json:"confirmed_at"`
		Reason       string   `json:"reason"`
	} `json:"identifications"`
	ExcludedCandidates []struct {
		Source  string `json:"source"`
		EntryID string `json:"entry_id"`
	} `json:"excluded_candidates"`
}

// History proposals become durable identification conclusions at Open, the owner can mark and
// unmark a series as owner-reviewed, and an agent reads per-status counts within its scope.
func TestIdentificationDerivesHistoryAndReportsProgress(t *testing.T) {
	ctx := t.Context()
	store, cfg := fixture(t)
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Granted", Path: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	other, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Other", Path: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	ids := map[string]int64{}
	for _, name := range []string{"applied", "rejected", "pending", "untouched"} {
		s, e := store.CreateSeries(ctx, database.CreateSeriesParams{Name: name, LibraryID: lib.ID, Path: lib.Path + "/" + name})
		if e != nil {
			t.Fatal(e)
		}
		ids[name] = s.ID
	}
	if _, err = store.CreateSeries(ctx, database.CreateSeriesParams{Name: "elsewhere", LibraryID: other.ID, Path: other.Path + "/elsewhere"}); err != nil {
		t.Fatal(err)
	}
	history := []struct {
		series   int64
		provider string
		sourceID int64
		url      string
		status   string
		payload  string
	}{
		{ids["applied"], "Bangumi", 1234, "", "applied", `{"Title":"Applied CN","OriginalTitle":"Applied JP"}`},
		{ids["rejected"], "AniList", 77, "https://anilist.co/manga/77", "rejected", `{}`},
		{ids["pending"], "Bangumi", 55, "", "pending", `{}`},
	}
	for _, h := range history {
		if _, err = store.DB().ExecContext(ctx, `INSERT INTO metadata_reviews(series_id,provider,source_url,source_id,status,raw_payload,applied_at) VALUES(?,?,?,?,?,?,CASE WHEN ?='applied' THEN CURRENT_TIMESTAMP END)`, h.series, h.provider, h.url, h.sourceID, h.status, h.payload, h.status); err != nil {
			t.Fatal(err)
		}
	}

	open := func() (*bootstrap.Process, *httptest.Server) {
		process, e := bootstrap.Open(ctx, store, cfg, bootstrap.Options{})
		if e != nil {
			t.Fatal(e)
		}
		router := chi.NewRouter()
		process.HTTP.SetupRoutes(router)
		return process, httptest.NewServer(router)
	}
	process, server := open()
	var cookie *http.Cookie
	var csrf string
	request := func(method, path string) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(method, path, nil)
		if cookie != nil {
			r.AddCookie(cookie)
			r.Header.Set("X-CSRF-Token", csrf)
		}
		w := httptest.NewRecorder()
		server.Config.Handler.ServeHTTP(w, r)
		return w
	}
	setup := httptest.NewRecorder()
	server.Config.Handler.ServeHTTP(setup, httptest.NewRequest("POST", "/api/auth/setup", strings.NewReader(`{"username":"admin","password":"password123"}`)))
	if setup.Code != http.StatusOK {
		t.Fatalf("setup: %d %s", setup.Code, setup.Body)
	}
	cookie = setup.Result().Cookies()[0]
	var session struct {
		CSRF string `json:"csrf_token"`
	}
	if err = json.Unmarshal(setup.Body.Bytes(), &session); err != nil {
		t.Fatal(err)
	}
	csrf = session.CSRF
	read := func(series int64) identificationView {
		t.Helper()
		w := request("GET", "/api/series/"+strconv.FormatInt(series, 10)+"/identification")
		if w.Code != http.StatusOK {
			t.Fatalf("identification %d: %d %s", series, w.Code, w.Body)
		}
		var view identificationView
		if e := json.Unmarshal(w.Body.Bytes(), &view); e != nil {
			t.Fatal(e)
		}
		return view
	}

	applied := read(ids["applied"])
	if applied.Status != "identified" || len(applied.Identifications) != 1 {
		t.Fatalf("applied history %+v", applied)
	}
	conclusion := applied.Identifications[0]
	if conclusion.Source != "bangumi" || conclusion.EntryID != "1234" || conclusion.EntryURL != "https://bgm.tv/subject/1234" ||
		conclusion.Confirmer != "human" || conclusion.ConfirmedAt == "" || conclusion.Reason == "" ||
		conclusion.SourceTitle != "Applied CN" || conclusion.OriginalName != "Applied JP" {
		t.Fatalf("applied conclusion %+v", conclusion)
	}
	rejected := read(ids["rejected"])
	if rejected.Status != "unprocessed" || len(rejected.Identifications) != 0 || len(rejected.ExcludedCandidates) != 1 ||
		rejected.ExcludedCandidates[0].Source != "anilist" || rejected.ExcludedCandidates[0].EntryID != "77" {
		t.Fatalf("rejected history %+v", rejected)
	}
	for _, name := range []string{"pending", "untouched"} {
		if view := read(ids[name]); view.Status != "unprocessed" || len(view.Identifications) != 0 || len(view.ExcludedCandidates) != 0 {
			t.Fatalf("%s %+v", name, view)
		}
	}

	snapshot := cfg.Snapshot()
	snapshot.MCP.PublicURL = server.URL
	snapshot.MCP.AllowLANHTTP = true
	cfg.Replace(&snapshot)
	issued, err := delegated.New(delegated.NewSQLStore(store.DB())).Issue(ctx, 1, delegated.Restrictions{UserID: 1, Name: "progress", LibraryIDs: []int64{lib.ID}, Capabilities: []string{delegated.Read}})
	if err != nil {
		t.Fatal(err)
	}
	progress := func() map[string]any {
		t.Helper()
		client := mcp.NewClient(&mcp.Implementation{Name: "progress", Version: "1"}, nil)
		httpClient := *server.Client()
		httpClient.Transport = &bearerTransport{base: server.Client().Transport, token: issued.Token}
		mcpSession, e := client.Connect(ctx, &mcp.StreamableClientTransport{Endpoint: server.URL + "/mcp", HTTPClient: &httpClient}, &mcp.ClientSessionOptions{ProtocolVersion: "2025-11-25"})
		if e != nil {
			t.Fatal(e)
		}
		defer mcpSession.Close()
		call, e := mcpSession.CallTool(ctx, &mcp.CallToolParams{Name: "library_get_identification_progress", Arguments: map[string]any{}})
		if e != nil || call.IsError {
			t.Fatalf("progress %+v %v", call, e)
		}
		var payload map[string]any
		for _, block := range call.Content {
			if text, ok := block.(*mcp.TextContent); ok {
				_ = json.Unmarshal([]byte(text.Text), &payload)
			}
		}
		if payload == nil {
			t.Fatalf("progress has no JSON text copy: %+v", call.Content)
		}
		return payload
	}
	counts := func(p map[string]any) string {
		c, _ := p["counts"].(map[string]any)
		return strings.Join([]string{"u=" + jsonNumber(c["unprocessed"]), "i=" + jsonNumber(c["identified"]), "o=" + jsonNumber(c["owner_reviewed"]), "h=" + jsonNumber(c["needs_human"]), "r=" + jsonNumber(c["needs_recheck"]), "n=" + jsonNumber(c["not_found"]), "t=" + jsonNumber(p["total"])}, " ")
	}
	if got := counts(progress()); got != "u=3 i=1 o=0 h=0 r=0 n=0 t=4" {
		t.Fatalf("initial progress %s", got)
	}

	target := "/api/series/" + strconv.FormatInt(ids["untouched"], 10) + "/identification/owner-review"
	if w := request("PUT", target); w.Code != http.StatusOK {
		t.Fatalf("set owner-reviewed: %d %s", w.Code, w.Body)
	}
	if view := read(ids["untouched"]); view.Status != "owner_reviewed" || view.OwnerReviewedAt == "" {
		t.Fatalf("owner-reviewed %+v", view)
	}
	if got := counts(progress()); got != "u=2 i=1 o=1 h=0 r=0 n=0 t=4" {
		t.Fatalf("owner-reviewed progress %s", got)
	}
	if w := request("DELETE", target); w.Code != http.StatusOK {
		t.Fatalf("withdraw owner-reviewed: %d %s", w.Code, w.Body)
	}
	if view := read(ids["untouched"]); view.Status != "unprocessed" || view.OwnerReviewedAt != "" {
		t.Fatalf("withdrawn %+v", view)
	}
	if w := request("PUT", "/api/series/999999/identification/owner-review"); w.Code != http.StatusNotFound {
		t.Fatalf("unknown series: %d", w.Code)
	}

	// Deriving again on the next Open leaves the conclusions as they were.
	server.Close()
	process.Close()
	process, server = open()
	defer process.Close()
	defer server.Close()
	if again := read(ids["applied"]); len(again.Identifications) != 1 || !reflect.DeepEqual(again.Identifications[0], conclusion) {
		t.Fatalf("re-derived applied %+v", again)
	}
	if again := read(ids["rejected"]); len(again.ExcludedCandidates) != 1 || again.Status != "unprocessed" {
		t.Fatalf("re-derived rejected %+v", again)
	}

	// Deleting a series deletes its conclusions along with it.
	if _, err = store.DB().ExecContext(ctx, `DELETE FROM series WHERE id=?`, ids["applied"]); err != nil {
		t.Fatal(err)
	}
	snapshot = cfg.Snapshot()
	snapshot.MCP.PublicURL = server.URL
	cfg.Replace(&snapshot)
	if got := counts(progress()); got != "u=3 i=0 o=0 h=0 r=0 n=0 t=3" {
		t.Fatalf("after deletion %s", got)
	}
}

func jsonNumber(v any) string {
	if f, ok := v.(float64); ok {
		return strconv.FormatFloat(f, 'f', -1, 64)
	}
	return "?"
}
