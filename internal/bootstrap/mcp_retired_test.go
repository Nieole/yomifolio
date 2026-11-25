package bootstrap_test

import (
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"yomifolio/internal/bootstrap"
	"yomifolio/internal/database"
)

// retiredTools are the fine-grained identification chain and the internal-model tools.
var retiredTools = []string{
	"library_search_sources", "library_get_source_search", "library_propose_match",
	"library_get_match_proposal", "library_get_enrichment_state", "library_enrich_metadata",
	"library_enrich_metadata_batch", "library_assess_match", "library_get_model_operation",
}

// The retired tools are gone from every listing and every call to them is refused alike;
// internal_llm can no longer be issued or kept by narrowing, and on an existing credential it
// reaches no tool, while its model-budget records stay in the database.
func TestMCPRetiredToolsAndInternalLLM(t *testing.T) {
	ctx := t.Context()
	store, cfg := fixture(t)
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Retired", Path: t.TempDir(), ScanMode: "none"})
	if err != nil {
		t.Fatal(err)
	}
	series, err := store.CreateSeries(ctx, database.CreateSeriesParams{Name: "Retired series", LibraryID: lib.ID, Path: lib.Path + "/s"})
	if err != nil {
		t.Fatal(err)
	}
	process, err := bootstrap.Open(ctx, store, cfg, bootstrap.Options{})
	if err != nil {
		t.Fatal(err)
	}
	defer process.Close()
	request := sourceHTTP(t, process)
	router := chi.NewRouter()
	process.HTTP.SetupRoutes(router)
	server := httptest.NewServer(router)
	defer server.Close()
	snapshot := cfg.Snapshot()
	snapshot.MCP.PublicURL = server.URL
	snapshot.MCP.AllowLANHTTP = true
	cfg.Replace(&snapshot)

	issue := func(name string, capabilities string, status int) struct{ ID, Token string } {
		t.Helper()
		rec := request("POST", "/mcp/credentials", fmt.Sprintf(`{"user_id":1,"name":%q,"library_ids":[%d],"capabilities":%s}`, name, lib.ID, capabilities), status)
		var out struct{ ID, Token string }
		if status == 200 {
			if e := json.Unmarshal(rec.Body.Bytes(), &out); e != nil {
				t.Fatal(e)
			}
		}
		return out
	}
	issue("model", `["read","internal_llm"]`, 400)

	// A stored credential may still carry the capability.
	legacy := issue("legacy", `["read","metadata_write"]`, 200)
	if _, err = store.DB().ExecContext(ctx, `UPDATE mcp_credentials SET capabilities='["read","metadata_write","internal_llm"]' WHERE id=?`, legacy.ID); err != nil {
		t.Fatal(err)
	}
	request("PATCH", "/mcp/credentials/"+legacy.ID, fmt.Sprintf(`{"user_id":1,"name":"legacy","library_ids":[%d],"capabilities":["read","internal_llm"]}`, lib.ID), 400)
	modelOnly := issue("model-only", `["read"]`, 200)
	if _, err = store.DB().ExecContext(ctx, `UPDATE mcp_credentials SET capabilities='["internal_llm"]' WHERE id=?`, modelOnly.ID); err != nil {
		t.Fatal(err)
	}
	// Existing budget records survive; nothing reads them any more.
	if _, err = store.DB().ExecContext(ctx, `INSERT INTO mcp_model_operations(id,user_id,credential_id,library_id,series_id,purpose,search_id,allowance,used,evidence) VALUES('kept',1,?,?,?,'match_assessment','s',2,1,'{}')`, legacy.ID, lib.ID, series.ID); err != nil {
		t.Fatal(err)
	}

	connect := func(token string) *mcp.ClientSession {
		t.Helper()
		httpClient := *server.Client()
		httpClient.Transport = &bearerTransport{base: server.Client().Transport, token: token}
		session, e := mcp.NewClient(&mcp.Implementation{Name: "retired", Version: "1"}, nil).Connect(ctx, &mcp.StreamableClientTransport{Endpoint: server.URL + "/mcp", HTTPClient: &httpClient}, &mcp.ClientSessionOptions{ProtocolVersion: "2025-11-25"})
		if e != nil {
			t.Fatal(e)
		}
		return session
	}
	session := connect(legacy.Token)
	defer session.Close()
	listed, err := session.ListTools(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	// The initialization result teaches the main loop and one line per other primitive.
	instructions := session.InitializeResult().Instructions
	for _, want := range []string{"library_claim_identification_batch", "library_submit_identification_verdicts", "report", "without asking",
		"library_research_series", "library_get_identification_progress", "library_get_identification_images", "library_correct_series_authors",
		"library_improve_series_cover", "library_replace_identification", "library_correct_series_field", "library_add_series_relation", "library_undo_metadata_operation", "library_find_duplicate_series",
		"library_get_tag_usage", "library_report_series_issue", "library_start_metadata_cleanup"} {
		if !strings.Contains(instructions, want) {
			t.Errorf("instructions lack %q: %s", want, instructions)
		}
	}
	for _, name := range retiredTools {
		if offersTool(listed, name) {
			t.Errorf("retired tool %s still listed", name)
		}
	}
	refusal := ""
	for _, name := range retiredTools {
		out, e := session.CallTool(ctx, &mcp.CallToolParams{Name: name, Arguments: map[string]any{"series_id": series.ID}})
		if e != nil || !out.IsError || len(out.Content) != 1 {
			t.Fatalf("%s not refused as a tool result: %+v %v", name, out, e)
		}
		text := out.Content[0].(*mcp.TextContent).Text
		if refusal == "" {
			refusal = text
		}
		if text != refusal || !strings.Contains(text, "library_claim_identification_batch") {
			t.Errorf("%s refused differently or without the next step: %q", name, text)
		}
	}

	only := connect(modelOnly.Token)
	defer only.Close()
	listed, err = only.ListTools(ctx, nil)
	if err != nil || len(listed.Tools) != 0 {
		names := []string{}
		for _, tool := range listed.Tools {
			names = append(names, tool.Name)
		}
		slices.Sort(names)
		t.Fatalf("internal_llm alone still reaches tools: %v %v", names, err)
	}

	var kept int
	if err = store.DB().QueryRowContext(ctx, `SELECT COUNT(*) FROM mcp_model_operations`).Scan(&kept); err != nil || kept != 1 {
		t.Fatalf("model budget records %d %v", kept, err)
	}
}
