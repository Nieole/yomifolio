package bootstrap_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http/httptest"
	"path/filepath"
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

type correctionView struct {
	Outcome   string `json:"outcome"`
	Reason    string `json:"reason"`
	Operation *struct {
		ID      string `json:"id"`
		Outcome string `json:"outcome"`
	} `json:"operation"`
	Withdrawal *struct {
		ID string `json:"id"`
	} `json:"withdrawal"`
	Supplement *struct {
		ID string `json:"id"`
	} `json:"supplement"`
}

// An agent corrects its own work: it replaces an identification it confirmed, withdrawing the
// fields that identification filled and nobody changed, and corrects source-backed values with
// an undoable receipt. Human work is refused with a hint to report, and a challenged human
// identification puts the series up for recheck without touching its fields.
func TestAgentCorrectsItsOwnIdentification(t *testing.T) {
	ctx := t.Context()
	store, cfg := fixture(t)
	root := t.TempDir()
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Comics", Path: root, ScanMode: "none", ScanFormats: "cbz"})
	if err != nil {
		t.Fatal(err)
	}
	ids := map[string]int64{}
	for _, name := range []string{"Alpha", "Bravo"} {
		s, e := store.CreateSeries(ctx, database.CreateSeriesParams{LibraryID: lib.ID, Name: name, Path: filepath.Join(root, name)})
		if e != nil {
			t.Fatal(e)
		}
		ids[name] = s.ID
	}
	// Alpha carries the scan placeholder title; Bravo a summary someone typed or ComicInfo imported.
	if _, err = store.DB().ExecContext(ctx, `UPDATE series SET title=name, locked_fields='title' WHERE id=?`, ids["Alpha"]); err != nil {
		t.Fatal(err)
	}
	if _, err = store.DB().ExecContext(ctx, `UPDATE series SET summary='typed summary' WHERE id=?`, ids["Bravo"]); err != nil {
		t.Fatal(err)
	}
	sources := &recordingSources{queries: map[string][]string{}, search: func(_ context.Context, source, query string) ([]*metadata.SeriesMetadata, int, error) {
		if source != "bangumi" {
			return nil, 0, errors.New("source down")
		}
		// Two Bangumi entries per series: 1 is the wrong one, 2 the right one.
		var out []*metadata.SeriesMetadata
		for n := 1; n <= 2; n++ {
			out = append(out, &metadata.SeriesMetadata{Title: fmt.Sprintf("%s %d", query, n), Publisher: fmt.Sprintf("Pub %d", n), Status: fmt.Sprintf("status %d", n),
				SourceID: n, SourceURL: fmt.Sprintf("https://bgm.tv/subject/%d", n), SiteRating: &metadata.SiteRating{Value: float64(5 + n), Scale: 10}})
		}
		return out, 2, nil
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
	read := func(name string) seriesContextView {
		t.Helper()
		var v seriesContextView
		if e := json.Unmarshal(request("GET", fmt.Sprintf("/series/%d/context", ids[name]), "", 200).Body.Bytes(), &v); e != nil {
			t.Fatal(e)
		}
		return v
	}
	identity := func(name string) map[string]any {
		t.Helper()
		var v map[string]any
		if e := json.Unmarshal(request("GET", fmt.Sprintf("/series/%d/identification", ids[name]), "", 200).Body.Bytes(), &v); e != nil {
			t.Fatal(e)
		}
		return v
	}
	receipts := func(name string) int {
		t.Helper()
		var page struct {
			Operations []json.RawMessage `json:"operations"`
		}
		call("library_list_metadata_operations", map[string]any{"series_id": ids[name]}, &page)
		return len(page.Operations)
	}
	correct := func(key, name, field, value string) correctionView {
		t.Helper()
		var out correctionView
		call("library_correct_series_field", map[string]any{"request_key": key, "series_id": ids[name], "field": field, "value": value, "reason": "source lists the wrong value"}, &out)
		return out
	}
	replace := func(key, name, entry string) correctionView {
		t.Helper()
		var out correctionView
		call("library_replace_identification", map[string]any{"request_key": key, "series_id": ids[name], "source": "bangumi", "entry_id": entry, "reason": "volume count matches entry 2"}, &out)
		return out
	}
	refused := func(what string, got correctionView) {
		t.Helper()
		if got.Outcome != "rejected" || !strings.Contains(got.Reason, "report") {
			t.Fatalf("%s should be refused with a hint to report: %+v", what, got)
		}
	}
	request("POST", "/system/batch-scrape", `{}`, 200)
	waitPrefetchRuns(t, request, "completed", 1)

	var submitted submitView
	call("library_submit_identification_verdicts", map[string]any{"request_key": "alpha", "verdicts": []map[string]any{{"series_id": ids["Alpha"], "verdict": "identify",
		"identifications": []map[string]any{{"source": "bangumi", "entry_id": "1"}}, "reason": "title matches"}}}, &submitted)
	alpha := read("Alpha")
	if alpha.Series.Title.String != "Alpha 1" || alpha.Series.Publisher.String != "Pub 1" || alpha.Series.Status.String != "status 1" {
		t.Fatalf("alpha after first identification %+v", alpha.Series)
	}
	// A human changes the status afterwards; that value is theirs from now on.
	if _, err = store.DB().ExecContext(ctx, `UPDATE series SET status='finished by hand' WHERE id=?`, ids["Alpha"]); err != nil {
		t.Fatal(err)
	}

	// Replacing the agent's identification withdraws the unchanged fields and supplements from the
	// new entry; the human status stays. Both operations leave a receipt.
	before := receipts("Alpha")
	replaced := replace("replace-alpha", "Alpha", "2")
	if replaced.Outcome != "accepted" || replaced.Withdrawal == nil || replaced.Supplement == nil {
		t.Fatalf("replace %+v", replaced)
	}
	alpha = read("Alpha")
	if alpha.Series.Title.String != "Alpha 2" || alpha.Series.Publisher.String != "Pub 2" || alpha.Series.Status.String != "finished by hand" ||
		!strings.Contains(alpha.Series.LockedFields.String, "title") || len(alpha.Links) != 1 || alpha.Links[0].URL != "https://bgm.tv/subject/2" {
		t.Fatalf("alpha after replace %+v %+v", alpha.Series, alpha.Links)
	}
	if got := receipts("Alpha"); got != before+2 {
		t.Fatalf("replace receipts %d -> %d", before, got)
	}
	if ident := identity("Alpha")["identifications"].([]any); len(ident) != 1 || ident[0].(map[string]any)["entry_id"] != "2" {
		t.Fatalf("alpha identification %+v", ident)
	}
	if again := replace("replace-alpha", "Alpha", "2"); again.Supplement == nil || again.Supplement.ID != replaced.Supplement.ID {
		t.Fatalf("replay %+v", again)
	}

	// Correcting a source-backed value writes it with a reason and an undoable receipt.
	fixed := correct("fix-pub", "Alpha", "publisher", "Right Pub")
	if fixed.Outcome != "accepted" || fixed.Operation == nil || read("Alpha").Series.Publisher.String != "Right Pub" {
		t.Fatalf("correct %+v", fixed)
	}
	var undone struct {
		Outcome string `json:"outcome"`
	}
	call("library_undo_metadata_operation", map[string]any{"request_key": "undo-fix-pub", "operation_id": fixed.Operation.ID}, &undone)
	if undone.Outcome != "changed" || read("Alpha").Series.Publisher.String != "Pub 2" {
		t.Fatalf("undo correction %s %+v", undone.Outcome, read("Alpha").Series)
	}

	// Human work is out of reach: a value changed by hand, a typed or imported value, a locked
	// field, the placeholder title and the cover.
	refused("human-changed status", correct("c1", "Alpha", "status", "x"))
	refused("typed summary", correct("c2", "Bravo", "summary", "x"))
	refused("placeholder title", correct("c3", "Alpha", "title", "x"))
	if _, err = store.DB().ExecContext(ctx, `UPDATE series SET locked_fields='title,publisher' WHERE id=?`, ids["Alpha"]); err != nil {
		t.Fatal(err)
	}
	refused("locked publisher", correct("c4", "Alpha", "publisher", "x"))
	if res, e := session.CallTool(ctx, &mcp.CallToolParams{Name: "library_correct_series_field", Arguments: map[string]any{"request_key": "c5", "series_id": ids["Alpha"], "field": "cover", "value": "x", "reason": "r"}}); e != nil || !res.IsError {
		t.Fatalf("cover correction accepted %+v %v", res, e)
	}
	if a := read("Alpha").Series; a.Status.String != "finished by hand" || a.Publisher.String != "Pub 2" || a.Title.String != "Alpha 2" {
		t.Fatalf("refusals changed alpha %+v", a)
	}

	// A human-confirmed identification cannot be replaced; the agent challenges it instead and
	// the series goes up for recheck with its fields untouched.
	if _, err = store.DB().ExecContext(ctx, `INSERT INTO series_identifications(series_id,source,entry_id,entry_url,source_title,original_name,aliases,confirmer,confirmer_user_id,credential_id,reason,confirmed_at)
VALUES(?,'bangumi','1','https://bgm.tv/subject/1','Bravo 1','','[]','human',1,'','by hand',?)`, ids["Bravo"], time.Now().UTC()); err != nil {
		t.Fatal(err)
	}
	refused("human identification", replace("replace-bravo", "Bravo", "2"))
	if got := replace("replace-bravo", "Bravo", "2").Reason; !strings.Contains(got, "challenged_human_identification") {
		t.Fatalf("refusal names no report category: %q", got)
	}
	bravo := read("Bravo")
	var filed struct {
		Filed bool `json:"filed"`
	}
	call("library_report_series_issue", map[string]any{"series_id": ids["Bravo"], "category": "challenged_human_identification", "reason": "volume count matches entry 2"}, &filed)
	if !filed.Filed || identity("Bravo")["status"] != "needs_recheck" {
		t.Fatalf("challenge %+v %v", filed, identity("Bravo")["status"])
	}
	if after := read("Bravo"); after.Series.Summary.String != bravo.Series.Summary.String || after.Series.Title != bravo.Series.Title {
		t.Fatalf("challenge changed bravo %+v", after.Series)
	}
}
