package bootstrap_test

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"yomifolio/internal/api"
	"yomifolio/internal/application/delegated"
	"yomifolio/internal/bootstrap"
	"yomifolio/internal/database"
	"yomifolio/internal/metadata"
)

// A listing advertises only the tools the credential's current capabilities cover, and every
// structured result also carries its payload as text for clients that read content only.
func TestMCPListingFollowsGrantedCapabilities(t *testing.T) {
	ctx := t.Context()
	// Run reads follow the credential's own work, so every capability keeps them.
	runReads := []string{"library_get_run", "library_wait_run", "library_cancel_run", "library_list_runs"}
	cases := []struct {
		capability string
		want       []string
	}{
		{capability: delegated.Read, want: append(slices.Clone(runReads),
			"library_get_series", "library_find_series", "library_list_books", "library_get_book_clues",
			"library_get_enrichment_state", "library_get_metadata_operation", "library_list_metadata_operations",
			"library_get_series_cover", "library_get_page_thumbnails",
			"library_search_sources", "library_get_source_search", "library_get_match_proposal",
			"library_get_identification_progress", "library_get_identification_images",
			"library_find_duplicate_series", "library_get_tag_usage", "library_report_series_issue")},
		{capability: delegated.MetadataWrite, want: append(slices.Clone(runReads),
			"library_enrich_metadata", "library_enrich_metadata_batch", "library_undo_metadata_operation",
			"library_propose_match", "library_add_series_relation",
			"library_correct_series_authors", "library_improve_series_cover",
			"library_claim_identification_batch", "library_submit_identification_verdicts", "library_research_series",
			"library_replace_identification", "library_correct_series_field")},
		{capability: delegated.ScanControl, want: append(slices.Clone(runReads), "library_start_scan")},
		{capability: delegated.InternalLLM, want: append(slices.Clone(runReads),
			"library_assess_match", "library_get_model_operation")},
		{capability: delegated.Cleanup, want: append(slices.Clone(runReads),
			"library_start_metadata_cleanup", "library_get_metadata_cleanup",
			"library_cleanup_metadata_operation")},
	}
	store, cfg := fixture(t)
	if _, err := store.CreateUser(ctx, database.CreateUserParams{Username: "admin", PasswordHash: "unused", Role: "admin"}); err != nil {
		t.Fatal(err)
	}
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Granted", Path: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	series, err := store.CreateSeries(ctx, database.CreateSeriesParams{Name: "Granted series", LibraryID: lib.ID, Path: lib.Path + "/granted"})
	if err != nil {
		t.Fatal(err)
	}
	// A book lets the cover probe reach a persisted conflict instead of a rejection.
	book, err := store.CreateBook(ctx, database.CreateBookParams{LibraryID: lib.ID, SeriesID: series.ID, Name: "granted", Path: lib.Path + "/granted/1.cbz", PageCount: 2})
	if err != nil {
		t.Fatal(err)
	}
	// The research probe starts a search run; a source double keeps it off the network.
	quiet := &recordingSources{queries: map[string][]string{}, search: func(context.Context, string, string) ([]*metadata.SeriesMetadata, int, error) { return nil, 0, nil }}
	process, err := bootstrap.Open(ctx, store, cfg, bootstrap.Options{Sources: api.ExternalSources{Metadata: quiet.provider, Unthrottled: true}})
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
	connect := func(capabilities []string, name string) *mcp.ClientSession {
		t.Helper()
		issued, e := svc.Issue(ctx, 1, delegated.Restrictions{UserID: 1, Name: name, LibraryIDs: []int64{lib.ID}, Capabilities: capabilities})
		if e != nil {
			t.Fatal(e)
		}
		client := mcp.NewClient(&mcp.Implementation{Name: "listing", Version: "1"}, nil)
		httpClient := *server.Client()
		httpClient.Transport = &bearerTransport{base: server.Client().Transport, token: issued.Token}
		session, e := client.Connect(ctx, &mcp.StreamableClientTransport{Endpoint: server.URL + "/mcp", HTTPClient: &httpClient}, &mcp.ClientSessionOptions{ProtocolVersion: "2025-11-25"})
		if e != nil {
			t.Fatal(e)
		}
		return session
	}
	for _, tc := range cases {
		t.Run(tc.capability, func(t *testing.T) {
			session := connect([]string{tc.capability}, tc.capability)
			defer session.Close()
			listed, e := session.ListTools(ctx, nil)
			if e != nil {
				t.Fatal(e)
			}
			names := make([]string, 0, len(listed.Tools))
			for _, tool := range listed.Tools {
				names = append(names, tool.Name)
			}
			slices.Sort(names)
			slices.Sort(tc.want)
			if !slices.Equal(names, tc.want) {
				t.Fatalf("listing %v want %v", names, tc.want)
			}
		})
	}
	session := connect([]string{delegated.Read, delegated.MetadataWrite, delegated.ScanControl, delegated.InternalLLM, delegated.Cleanup}, "all")
	defer session.Close()
	listed, err := session.ListTools(ctx, nil)
	assertMCPToolDiscovery(t, listed, err)
	assertToolContracts(t, session, listed, series.ID, lib.ID, book.ID)
	call, err := session.CallTool(ctx, &mcp.CallToolParams{Name: "library_get_series", Arguments: map[string]any{"series_id": series.ID}})
	if err != nil || call.IsError {
		t.Fatalf("series %+v %v", call, err)
	}
	text := ""
	for _, block := range call.Content {
		if content, ok := block.(*mcp.TextContent); ok {
			text = content.Text
		}
	}
	var payload map[string]any
	if text == "" || json.Unmarshal([]byte(text), &payload) != nil {
		t.Fatalf("text content is not the result payload: %q", text)
	}
	if payload["name"] != "Granted series" || call.StructuredContent == nil {
		t.Fatalf("structured %+v text %s", call.StructuredContent, text)
	}
}

// retiringTools are replaced later in this effort, so their descriptions keep the old shape.
var retiringTools = map[string]bool{
	"library_search_sources": true, "library_get_source_search": true, "library_propose_match": true,
	"library_get_match_proposal": true, "library_get_enrichment_state": true, "library_enrich_metadata": true,
	"library_enrich_metadata_batch": true, "library_assess_match": true, "library_get_model_operation": true,
}

// assertToolContracts walks every registered tool: each needs a probe call here, every successful
// result carries its JSON text copy, and retained tools keep a short description with an example.
func assertToolContracts(t *testing.T, session *mcp.ClientSession, listed *mcp.ListToolsResult, seriesID, libraryID, bookID int64) {
	t.Helper()
	probes := map[string]map[string]any{
		"library_get_series":               {"series_id": seriesID},
		"library_find_series":              {"library_ids": []int64{libraryID}},
		"library_list_books":               {"series_id": seriesID},
		"library_get_book_clues":           {"book_id": 1},
		"library_get_enrichment_state":     {"series_id": seriesID},
		"library_get_metadata_operation":   {"operation_id": 1},
		"library_list_metadata_operations": {"series_id": seriesID},
		"library_get_series_cover":         {"series_id": seriesID},
		"library_get_page_thumbnails":      {"series_id": seriesID, "book_id": 1, "pages": []int{1}},
		"library_search_sources":           {"series_id": seriesID},
		"library_get_source_search":        {"search_id": 1},
		"library_get_match_proposal":       {"proposal_id": 1},
		"library_propose_match":            {"series_id": seriesID},
		"library_enrich_metadata":          {"series_id": seriesID},
		"library_enrich_metadata_batch":    {"series_ids": []int64{seriesID}},
		"library_undo_metadata_operation":  {"operation_id": 1},
		"library_add_series_relation":      {"source_series_id": seriesID, "target_series_id": seriesID},
		"library_correct_series_authors": {"request_key": "probe-authors", "series_id": seriesID,
			"expected_authors": []any{map[string]string{"name": "Absent", "role": "Writer"}},
			"corrections":      []any{map[string]any{"from": map[string]string{"name": "Absent", "role": "Writer"}, "to": map[string]string{"name": "Other", "role": "Writer"}, "reason": "probe"}}},
		"library_improve_series_cover": {"request_key": "probe-cover", "series_id": seriesID,
			"expected_cover": map[string]any{"book_id": bookID, "path": "probe.png", "locked": false, "automatic": true},
			"cover":          map[string]any{"book_id": bookID, "page": 1, "quality_compared": true, "reason": "probe"}},
		"library_start_scan":                  {"library_id": libraryID},
		"library_assess_match":                {"series_id": seriesID},
		"library_get_model_operation":         {"operation_id": 1},
		"library_start_metadata_cleanup":      {"series_ids": []int64{seriesID}},
		"library_get_metadata_cleanup":        {"cleanup_id": 1},
		"library_cleanup_metadata_operation":  {"operation_id": 1},
		"library_get_run":                     {"run_id": 1},
		"library_wait_run":                    {"run_id": 1},
		"library_cancel_run":                  {"run_id": 1},
		"library_list_runs":                   {},
		"library_get_identification_progress": {"library_ids": []int64{libraryID}},
		"library_get_identification_images":   {"series_id": seriesID},
		"library_claim_identification_batch":  {"library_ids": []int64{libraryID}},
		"library_find_duplicate_series":       {"library_ids": []int64{libraryID}},
		"library_get_tag_usage":               {"library_ids": []int64{libraryID}},
		"library_report_series_issue":         {"series_id": seriesID, "category": "tag_problem", "reason": "probe"},
		"library_submit_identification_verdicts": {"request_key": "probe", "verdicts": []map[string]any{
			{"series_id": seriesID, "verdict": "report", "category": "tag_problem", "reason": "probe"}}},
		"library_research_series": {"series_id": seriesID, "query": "Granted series"},
		// Both refuse on an unidentified series, which is still a successful result.
		"library_replace_identification": {"request_key": "probe", "series_id": seriesID, "source": "bangumi", "entry_id": "1", "reason": "probe"},
		"library_correct_series_field":   {"request_key": "probe", "series_id": seriesID, "field": "summary", "value": "probe", "reason": "probe"},
	}
	succeeded := 0
	for _, tool := range listed.Tools {
		args, ok := probes[tool.Name]
		if !ok {
			t.Errorf("tool %s has no contract probe; add one so its text copy is exercised", tool.Name)
			continue
		}
		if !retiringTools[tool.Name] && (len(tool.Description) > 400 || !strings.Contains(tool.Description, "Example:")) {
			t.Errorf("tool %s description needs <=400 characters and an Example: (%d) %q", tool.Name, len(tool.Description), tool.Description)
		}
		out, err := session.CallTool(t.Context(), &mcp.CallToolParams{Name: tool.Name, Arguments: args})
		if err != nil {
			t.Fatalf("%s protocol error: %v", tool.Name, err)
		}
		if mustSucceed[tool.Name] && out.IsError {
			t.Errorf("%s probe must succeed so its text copy is checked: %+v", tool.Name, out.Content)
		}
		if !out.IsError {
			succeeded++
			assertTextCopy(t, tool.Name, out)
		}
	}
	if succeeded == 0 {
		t.Fatal("no tool succeeded, so no text copy was checked")
	}
}

// mustSucceed names the tools whose probes reach a successful result.
var mustSucceed = map[string]bool{
	"library_get_identification_progress": true, "library_get_identification_images": true,
	"library_claim_identification_batch": true, "library_submit_identification_verdicts": true,
	"library_correct_series_authors": true, "library_improve_series_cover": true,
	"library_find_duplicate_series": true, "library_get_tag_usage": true, "library_report_series_issue": true,
	"library_research_series": true, "library_replace_identification": true, "library_correct_series_field": true,
}

// assertTextCopy requires a text block whose JSON equals the structured result.
func assertTextCopy(t *testing.T, name string, out *mcp.CallToolResult) {
	t.Helper()
	structured, _ := json.Marshal(out.StructuredContent)
	var want any
	_ = json.Unmarshal(structured, &want)
	for _, block := range out.Content {
		text, ok := block.(*mcp.TextContent)
		if !ok {
			continue
		}
		var got any
		if json.Unmarshal([]byte(text.Text), &got) == nil && reflect.DeepEqual(got, want) {
			return
		}
	}
	t.Errorf("%s result lacks a JSON text copy of %s", name, structured)
}
