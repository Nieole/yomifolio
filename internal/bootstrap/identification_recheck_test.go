package bootstrap_test

import (
	"archive/zip"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"yomifolio/internal/application/delegated"
	"yomifolio/internal/bootstrap"
	"yomifolio/internal/database"
)

// writeBook writes a one-page CBZ; an empty series writes no ComicInfo at all.
func writeBook(t *testing.T, path, series string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	f, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	z := zip.NewWriter(f)
	page, err := z.Create("001.png")
	if err == nil {
		_, err = page.Write([]byte("page"))
	}
	if err == nil && series != "" {
		var info interface{ Write([]byte) (int, error) }
		if info, err = z.Create("ComicInfo.xml"); err == nil {
			_, err = info.Write([]byte("<ComicInfo><Series>" + series + "</Series></ComicInfo>"))
		}
	}
	if err == nil {
		err = z.Close()
	}
	if err == nil {
		err = f.Close()
	}
	if err != nil {
		t.Fatal(err)
	}
}

// A real scan adding books to identified series marks the series needs-recheck only when a new
// book's ComicInfo series name contradicts the conclusion; original names and aliases count as
// agreement, books without the clue change nothing, and the conclusion itself is left intact.
func TestScanArrivalContradictingIdentificationNeedsRecheck(t *testing.T) {
	ctx := t.Context()
	store, cfg := fixture(t)
	root := t.TempDir()
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Lib", Path: root})
	if err != nil {
		t.Fatal(err)
	}
	ids := map[string]int64{}
	for _, name := range []string{"Original", "Alias", "Silent", "Clash", "Folder"} {
		writeBook(t, filepath.Join(root, name, "v01.cbz"), "")
		s, e := store.CreateSeries(ctx, database.CreateSeriesParams{Name: name, LibraryID: lib.ID, Path: filepath.Join(root, name)})
		if e != nil {
			t.Fatal(e)
		}
		ids[name] = s.ID
		if _, e = store.DB().ExecContext(ctx, `INSERT INTO metadata_reviews(series_id,provider,source_url,source_id,status,raw_payload,applied_at) VALUES(?,'Bangumi','',?,'applied',?,CURRENT_TIMESTAMP)`, s.ID, s.ID, `{"Title":"`+name+` CN","OriginalTitle":"`+name+`・原題"}`); e != nil {
			t.Fatal(e)
		}
	}
	process, err := bootstrap.Open(ctx, store, cfg, bootstrap.Options{})
	if err != nil {
		t.Fatal(err)
	}
	defer process.Close()
	router := chi.NewRouter()
	process.HTTP.SetupRoutes(router)
	server := httptest.NewServer(router)
	defer server.Close()
	if _, err = store.DB().ExecContext(ctx, `UPDATE series_identifications SET aliases='["Another Name"]' WHERE series_id=?`, ids["Alias"]); err != nil {
		t.Fatal(err)
	}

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

	finishedScans := func() int {
		t.Helper()
		w := request("GET", "/api/system/tasks?limit=100")
		if w.Code != http.StatusOK {
			t.Fatalf("tasks: %d %s", w.Code, w.Body)
		}
		var runs []struct {
			Type   string `json:"type"`
			Status string `json:"status"`
		}
		if e := json.Unmarshal(w.Body.Bytes(), &runs); e != nil {
			t.Fatal(e)
		}
		n := 0
		for _, run := range runs {
			if strings.Contains(run.Type, "scan") && !strings.Contains(run.Type, "cover") && run.Status == "completed" {
				n++
			}
		}
		return n
	}
	scan := func() {
		t.Helper()
		before := finishedScans()
		if w := request("POST", "/api/libraries/"+strconv.FormatInt(lib.ID, 10)+"/scan"); w.Code != http.StatusOK {
			t.Fatalf("scan: %d %s", w.Code, w.Body)
		}
		deadline := time.Now().Add(30 * time.Second)
		for finishedScans() == before {
			if time.Now().After(deadline) {
				t.Fatal("scan did not complete")
			}
			time.Sleep(20 * time.Millisecond)
		}
	}
	read := func(name string) identificationView {
		t.Helper()
		w := request("GET", "/api/series/"+strconv.FormatInt(ids[name], 10)+"/identification")
		if w.Code != http.StatusOK {
			t.Fatalf("identification %s: %d %s", name, w.Code, w.Body)
		}
		var view identificationView
		if e := json.Unmarshal(w.Body.Bytes(), &view); e != nil {
			t.Fatal(e)
		}
		return view
	}

	scan()
	before := map[string]identificationView{}
	for name := range ids {
		if before[name] = read(name); before[name].Status != "identified" {
			t.Fatalf("%s before arrivals %+v", name, before[name])
		}
	}

	writeBook(t, filepath.Join(root, "Original", "v02.cbz"), " original・原題 ")
	writeBook(t, filepath.Join(root, "Alias", "v02.cbz"), "ANOTHER NAME")
	writeBook(t, filepath.Join(root, "Silent", "v02.cbz"), "")
	writeBook(t, filepath.Join(root, "Clash", "v02.cbz"), "Entirely Different Work")
	writeBook(t, filepath.Join(root, "Folder", "v02.cbz"), "Folder")
	scan()

	for name := range ids {
		view := read(name)
		want := "identified"
		if name == "Clash" {
			want = "needs_recheck"
		}
		if view.Status != want {
			t.Fatalf("%s after arrival: status %s, want %s", name, view.Status, want)
		}
		if len(view.Identifications) != 1 || view.Identifications[0].SourceTitle != before[name].Identifications[0].SourceTitle ||
			view.Identifications[0].OriginalName != before[name].Identifications[0].OriginalName || view.Identifications[0].EntryID != before[name].Identifications[0].EntryID {
			t.Fatalf("%s conclusion changed: %+v", name, view.Identifications)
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
	client := mcp.NewClient(&mcp.Implementation{Name: "progress", Version: "1"}, nil)
	httpClient := *server.Client()
	httpClient.Transport = &bearerTransport{base: server.Client().Transport, token: issued.Token}
	mcpSession, err := client.Connect(ctx, &mcp.StreamableClientTransport{Endpoint: server.URL + "/mcp", HTTPClient: &httpClient}, &mcp.ClientSessionOptions{ProtocolVersion: "2025-11-25"})
	if err != nil {
		t.Fatal(err)
	}
	defer mcpSession.Close()
	call, err := mcpSession.CallTool(ctx, &mcp.CallToolParams{Name: "library_get_identification_progress", Arguments: map[string]any{}})
	if err != nil || call.IsError {
		t.Fatalf("progress %+v %v", call, err)
	}
	var payload struct {
		Counts struct {
			Identified   int `json:"identified"`
			NeedsRecheck int `json:"needs_recheck"`
		} `json:"counts"`
	}
	for _, block := range call.Content {
		if text, ok := block.(*mcp.TextContent); ok {
			_ = json.Unmarshal([]byte(text.Text), &payload)
		}
	}
	if payload.Counts.NeedsRecheck != 1 || payload.Counts.Identified != 4 {
		t.Fatalf("progress counts %+v", payload.Counts)
	}
}
