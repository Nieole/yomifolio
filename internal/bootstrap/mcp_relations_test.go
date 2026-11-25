package bootstrap_test

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"yomifolio/internal/application/delegated"
	"yomifolio/internal/bootstrap"
	"yomifolio/internal/database"
)

// An agent adds a franchise relation with a receipt, can read and undo it, cannot reach
// series outside its grant, and an undo never removes a relation changed afterwards.
func TestMCPFranchiseRelationAddAndUndo(t *testing.T) {
	ctx := t.Context()
	store, cfg := fixture(t)
	if _, err := store.CreateUser(ctx, database.CreateUserParams{Username: "admin", PasswordHash: "unused", Role: "admin"}); err != nil {
		t.Fatal(err)
	}
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Granted", Path: t.TempDir(), ScanMode: "none"})
	if err != nil {
		t.Fatal(err)
	}
	other, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Other", Path: t.TempDir(), ScanMode: "none"})
	if err != nil {
		t.Fatal(err)
	}
	mk := func(l database.Library, name string) int64 {
		row, e := store.CreateSeries(ctx, database.CreateSeriesParams{Name: name, LibraryID: l.ID, Path: l.Path + "/" + name})
		if e != nil {
			t.Fatal(e)
		}
		return row.ID
	}
	a, b, c, outside := mk(lib, "Alpha"), mk(lib, "Beta"), mk(lib, "Gamma"), mk(other, "Outside")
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
	issued, err := delegated.New(delegated.NewSQLStore(store.DB())).Issue(ctx, 1, delegated.Restrictions{UserID: 1, Name: "relations", LibraryIDs: []int64{lib.ID}, Capabilities: []string{delegated.Read, delegated.MetadataWrite}})
	if err != nil {
		t.Fatal(err)
	}
	client := mcp.NewClient(&mcp.Implementation{Name: "relations", Version: "1"}, nil)
	httpClient := *server.Client()
	httpClient.Transport = &bearerTransport{base: server.Client().Transport, token: issued.Token}
	session, err := client.Connect(ctx, &mcp.StreamableClientTransport{Endpoint: server.URL + "/mcp", HTTPClient: &httpClient}, &mcp.ClientSessionOptions{ProtocolVersion: "2025-11-25"})
	if err != nil {
		t.Fatal(err)
	}
	defer session.Close()
	type receipt struct {
		ID       string `json:"id"`
		Kind     string `json:"kind"`
		Outcome  string `json:"outcome"`
		Reason   string `json:"reason"`
		UndoneBy string `json:"undone_by"`
		Relation *struct {
			ID           int64  `json:"id"`
			SourceSeries int64  `json:"source_series_id"`
			TargetSeries int64  `json:"target_series_id"`
			RelationType string `json:"relation_type"`
		} `json:"relation"`
	}
	call := func(name string, args map[string]any) (receipt, *mcp.CallToolResult) {
		t.Helper()
		res, e := session.CallTool(ctx, &mcp.CallToolParams{Name: name, Arguments: args})
		if e != nil {
			t.Fatal(e)
		}
		var out receipt
		if !res.IsError {
			raw, _ := json.Marshal(res.StructuredContent)
			if e = json.Unmarshal(raw, &out); e != nil {
				t.Fatal(e)
			}
		}
		return out, res
	}
	forward := func(id int64) []database.ListForwardSeriesRelationsRow {
		rows, e := store.ListForwardSeriesRelations(ctx, id)
		if e != nil {
			t.Fatal(e)
		}
		return rows
	}

	added, res := call("library_add_series_relation", map[string]any{"request_key": "rel-1", "source_series_id": a, "target_series_id": b, "relation_type": "sequel", "reason": "volume 2 continues the story"})
	if res.IsError || added.Kind != "relation" || added.Outcome != "changed" || added.Relation == nil || added.Relation.TargetSeries != b {
		t.Fatalf("add %+v %+v", added, res)
	}
	assertTextCopy(t, "library_add_series_relation", res)
	if rows := forward(a); len(rows) != 1 || rows[0].TargetSeriesID != b || rows[0].RelationType != "sequel" {
		t.Fatalf("relations %+v", rows)
	}
	got, res := call("library_get_metadata_operation", map[string]any{"operation_id": added.ID})
	if res.IsError || got.Relation == nil || got.Reason != "volume 2 continues the story" {
		t.Fatalf("get %+v %+v", got, res)
	}

	// Unknown types, outside-grant and missing series are rejected; the last two alike.
	if _, res = call("library_add_series_relation", map[string]any{"request_key": "rel-bad", "source_series_id": a, "target_series_id": c, "relation_type": "cousin", "reason": "r"}); !res.IsError {
		t.Fatal("unknown relation type accepted")
	}
	_, outsideRes := call("library_add_series_relation", map[string]any{"request_key": "rel-out", "source_series_id": a, "target_series_id": outside, "relation_type": "sequel", "reason": "r"})
	_, missingRes := call("library_add_series_relation", map[string]any{"request_key": "rel-miss", "source_series_id": a, "target_series_id": outside + 100, "relation_type": "sequel", "reason": "r"})
	if !outsideRes.IsError || !missingRes.IsError {
		t.Fatalf("out-of-grant %+v missing %+v", outsideRes, missingRes)
	}
	if o, m := toolText(outsideRes), toolText(missingRes); o != m {
		t.Fatalf("denials distinguishable: %q vs %q", o, m)
	}
	if rows := forward(a); len(rows) != 1 {
		t.Fatalf("rejected adds wrote %+v", rows)
	}

	// An existing pair is left alone, and the receipt keeps the agent's reason.
	dup, res := call("library_add_series_relation", map[string]any{"request_key": "rel-dup", "source_series_id": b, "target_series_id": a, "relation_type": "prequel", "reason": "dup reason"})
	if res.IsError || dup.Outcome != "no-change" || dup.Relation != nil || !strings.Contains(dup.Reason, "dup reason") {
		t.Fatalf("duplicate %+v %+v", dup, res)
	}

	undone, res := call("library_undo_metadata_operation", map[string]any{"request_key": "undo-1", "operation_id": added.ID})
	if res.IsError || undone.Outcome != "changed" {
		t.Fatalf("undo %+v %+v", undone, res)
	}
	if rows := forward(a); len(rows) != 0 {
		t.Fatalf("undo left %+v", rows)
	}

	// A relation changed after it was added survives the undo as a conflict.
	second, _ := call("library_add_series_relation", map[string]any{"request_key": "rel-2", "source_series_id": b, "target_series_id": c, "relation_type": "spinoff", "reason": "side story"})
	if second.Relation == nil {
		t.Fatalf("second %+v", second)
	}
	if err = store.UpdateSeriesRelation(ctx, database.UpdateSeriesRelationParams{ID: second.Relation.ID, RelationType: "side_story"}); err != nil {
		t.Fatal(err)
	}
	conflict, res := call("library_undo_metadata_operation", map[string]any{"request_key": "undo-2", "operation_id": second.ID})
	if res.IsError || conflict.Outcome != "conflict" {
		t.Fatalf("conflict %+v %+v", conflict, res)
	}
	if rows := forward(b); len(rows) != 1 || rows[0].RelationType != "side_story" {
		t.Fatalf("changed relation removed %+v", rows)
	}

	// A relation whose target series is gone is a conflict, not a denial.
	third, _ := call("library_add_series_relation", map[string]any{"request_key": "rel-3", "source_series_id": a, "target_series_id": c, "relation_type": "crossover", "reason": "shared cast"})
	if _, err = store.DB().Exec(`DELETE FROM series WHERE id = ?`, c); err != nil {
		t.Fatal(err)
	}
	gone, res := call("library_undo_metadata_operation", map[string]any{"request_key": "undo-3", "operation_id": third.ID})
	if res.IsError || gone.Outcome != "conflict" {
		t.Fatalf("gone %+v %+v", gone, res)
	}
}

func toolText(res *mcp.CallToolResult) string {
	for _, block := range res.Content {
		if text, ok := block.(*mcp.TextContent); ok {
			return text.Text
		}
	}
	return ""
}
