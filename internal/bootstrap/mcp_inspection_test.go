package bootstrap_test

import (
	"encoding/json"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"yomifolio/internal/application/delegated"
	"yomifolio/internal/bootstrap"
	"yomifolio/internal/database"
)

// A read-only agent sweeps every granted library for suspected duplicates and tag usage and files
// non-identification reports as notes; neither a read credential nor an ordinary user's credential
// can claim or write.
func TestMCPInspectionPrimitives(t *testing.T) {
	ctx := t.Context()
	store, cfg := fixture(t)
	if _, err := store.CreateUser(ctx, database.CreateUserParams{Username: "admin", PasswordHash: "unused", Role: "admin"}); err != nil {
		t.Fatal(err)
	}
	member, err := store.CreateUser(ctx, database.CreateUserParams{Username: "member", PasswordHash: "unused", Role: "user"})
	if err != nil {
		t.Fatal(err)
	}
	libA, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "A", Path: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	libB, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "B", Path: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	hidden, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Hidden", Path: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	create := func(lib database.Library, name string) int64 {
		t.Helper()
		s, e := store.CreateSeries(ctx, database.CreateSeriesParams{Name: name, LibraryID: lib.ID, Path: lib.Path + "/" + name})
		if e != nil {
			t.Fatal(e)
		}
		return s.ID
	}
	// Same normalized name across libraries: full-width letters and bracketed noise fold away.
	nameA := create(libA, "[Group] Ｙｏｔｓｕｂａ")
	nameB := create(libB, "yotsuba!")
	// Different names, same source entry.
	entryA := create(libA, "Frieren")
	entryB := create(libB, "Sousou no Frieren")
	lonely := create(libA, "Lonely")
	hiddenTwin := create(hidden, "Lonely")
	for _, id := range []int64{entryA, entryB} {
		if _, err = store.DB().Exec(`INSERT INTO series_identifications(series_id,source,entry_id,entry_url,source_title,original_name,aliases,confirmer,confirmer_user_id,credential_id,reason,confirmed_at) VALUES(?,'bangumi','400602','','Frieren','','[]','human',1,'','seed',CURRENT_TIMESTAMP)`, id); err != nil {
			t.Fatal(err)
		}
	}
	if _, err = store.DB().Exec(`INSERT INTO tags(name) VALUES('Action'),('action '),('Secret')`); err != nil {
		t.Fatal(err)
	}
	tag := func(series int64, name string) {
		t.Helper()
		if _, e := store.DB().Exec(`INSERT INTO series_tags(series_id,tag_id) SELECT ?,id FROM tags WHERE name=?`, series, name); e != nil {
			t.Fatal(e)
		}
	}
	tag(nameA, "Action")
	tag(nameB, "Action")
	tag(entryA, "action ")
	tag(hiddenTwin, "Secret")

	process, err := bootstrap.Open(ctx, store, cfg, bootstrap.Options{})
	if err != nil {
		t.Fatal(err)
	}
	defer process.Close()
	router := chi.NewRouter()
	process.HTTP.SetupRoutes(router)
	server := httptest.NewServer(router)
	defer server.Close()
	snapshot := cfg.Snapshot()
	snapshot.MCP.PublicURL = server.URL
	snapshot.MCP.AllowLANHTTP = true
	cfg.Replace(&snapshot)
	svc := delegated.New(delegated.NewSQLStore(store.DB()))
	connect := func(user int64, capabilities []string) *mcp.ClientSession {
		t.Helper()
		issued, e := svc.Issue(ctx, 1, delegated.Restrictions{UserID: user, Name: "inspector", LibraryIDs: []int64{libA.ID, libB.ID}, Capabilities: capabilities})
		if e != nil {
			t.Fatal(e)
		}
		httpClient := *server.Client()
		httpClient.Transport = &bearerTransport{base: server.Client().Transport, token: issued.Token}
		session, e := mcp.NewClient(&mcp.Implementation{Name: "inspector", Version: "1"}, nil).Connect(ctx, &mcp.StreamableClientTransport{Endpoint: server.URL + "/mcp", HTTPClient: &httpClient}, &mcp.ClientSessionOptions{ProtocolVersion: "2025-11-25"})
		if e != nil {
			t.Fatal(e)
		}
		return session
	}
	call := func(session *mcp.ClientSession, name string, args map[string]any, out any) *mcp.CallToolResult {
		t.Helper()
		res, e := session.CallTool(ctx, &mcp.CallToolParams{Name: name, Arguments: args})
		if e != nil {
			t.Fatalf("%s: %v", name, e)
		}
		if out != nil && !res.IsError {
			raw, _ := json.Marshal(res.StructuredContent)
			if e = json.Unmarshal(raw, out); e != nil {
				t.Fatal(e)
			}
		}
		return res
	}
	type duplicates struct {
		Groups []struct {
			Key    string `json:"key"`
			Reason string `json:"reason"`
			Series []struct {
				ID        int64 `json:"id"`
				LibraryID int64 `json:"library_id"`
			} `json:"series"`
		} `json:"groups"`
		NextAfterKey string `json:"next_after_key"`
	}
	type tags struct {
		Items []struct {
			Name        string `json:"name"`
			SeriesCount int    `json:"series_count"`
		} `json:"items"`
		NextAfterName string `json:"next_after_name"`
	}
	// allUnprocessed reports whether every granted series apart from the two seeded identified ones
	// (entryA, entryB) is still unprocessed.
	allUnprocessed := func(session *mcp.ClientSession) bool {
		t.Helper()
		var progress struct {
			Counts struct {
				Unprocessed int `json:"unprocessed"`
			} `json:"counts"`
			Total int `json:"total"`
		}
		call(session, "library_get_identification_progress", map[string]any{}, &progress)
		return progress.Total > 0 && progress.Counts.Unprocessed == progress.Total-2
	}

	readOnly := connect(1, []string{delegated.Read})
	defer readOnly.Close()
	ordinary := connect(member.ID, []string{delegated.Read, delegated.MetadataWrite})
	defer ordinary.Close()
	for _, c := range []struct {
		label   string
		session *mcp.ClientSession
	}{{"read", readOnly}, {"ordinary", ordinary}} {
		label, session := c.label, c.session
		{
			var page duplicates
			if res := call(session, "library_find_duplicate_series", map[string]any{"limit": 1}, &page); res.IsError {
				t.Fatalf("duplicates %+v", res.Content)
			}
			seen := map[string][]int64{}
			for {
				if len(page.Groups) > 1 {
					t.Fatalf("limit 1 returned %d groups", len(page.Groups))
				}
				for _, g := range page.Groups {
					for _, s := range g.Series {
						seen[g.Reason] = append(seen[g.Reason], s.ID)
					}
				}
				if page.NextAfterKey == "" {
					break
				}
				after := page.NextAfterKey
				page = duplicates{}
				call(session, "library_find_duplicate_series", map[string]any{"limit": 1, "after_key": after}, &page)
			}
			if !sameIDs(seen["same_name"], []int64{nameA, nameB}) || !sameIDs(seen["same_source_entry"], []int64{entryA, entryB}) || len(seen) != 2 {
				t.Fatalf("duplicate groups %v; lonely %d must stay apart from the hidden library", seen, lonely)
			}

			var stats tags
			if res := call(session, "library_get_tag_usage", map[string]any{}, &stats); res.IsError {
				t.Fatalf("tags %+v", res.Content)
			}
			counts := map[string]int{}
			for _, item := range stats.Items {
				counts[item.Name] = item.SeriesCount
			}
			if counts["Action"] != 2 || counts["action "] != 1 || len(counts) != 2 {
				t.Fatalf("tag usage %+v", stats)
			}
			var firstTag tags
			call(session, "library_get_tag_usage", map[string]any{"limit": 1}, &firstTag)
			if len(firstTag.Items) != 1 || firstTag.NextAfterName == "" {
				t.Fatalf("tag page %+v", firstTag)
			}

			if res := call(session, "library_report_series_issue", map[string]any{"series_id": nameB, "category": "suspected_duplicate", "reason": "same as " + label}, nil); res.IsError {
				t.Fatalf("report %+v", res.Content)
			}
			if !allUnprocessed(session) {
				t.Fatal("a note changed an identification status")
			}
			for _, refused := range []map[string]any{
				{"series_id": nameB, "category": "ambiguous_candidates", "reason": "identification report"},
				{"series_id": hiddenTwin, "category": "tag_problem", "reason": "outside scope"},
			} {
				if res := call(session, "library_report_series_issue", refused, nil); !res.IsError {
					t.Fatalf("report %v accepted", refused)
				}
			}
			if res := call(session, "library_claim_identification_batch", map[string]any{}, nil); !res.IsError {
				t.Fatal("claim accepted")
			}
			call(session, "library_submit_identification_verdicts", map[string]any{"request_key": label, "verdicts": []map[string]any{
				{"series_id": nameA, "verdict": "not_found", "reason": "write attempt"}}}, nil)
			if !allUnprocessed(session) {
				t.Fatal("verdict written")
			}
		}
	}
	var reports int
	if err = store.DB().QueryRow(`SELECT count(*) FROM series_identification_reports WHERE series_id=?`, nameB).Scan(&reports); err != nil || reports != 2 {
		t.Fatalf("reports %d %v", reports, err)
	}
}

func sameIDs(got, want []int64) bool {
	if len(got) != len(want) {
		return false
	}
	seen := map[int64]bool{}
	for _, id := range got {
		seen[id] = true
	}
	for _, id := range want {
		if !seen[id] {
			return false
		}
	}
	return true
}
