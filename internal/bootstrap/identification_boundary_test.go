package bootstrap_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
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

// boundaryHarness is a scanned library whose series each have a Bangumi evidence packet with two
// entries (1 and 2), an admin web session and an agent MCP session with metadata_write and read.
type boundaryHarness struct {
	t       *testing.T
	store   database.Store
	root    string
	library int64
	ids     map[string]int64
	request func(method, path, body string, status int) *httptest.ResponseRecorder
	session *mcp.ClientSession
	router  chi.Router
}

func newBoundaryHarness(t *testing.T, names ...string) *boundaryHarness {
	t.Helper()
	ctx := t.Context()
	store, cfg := fixture(t)
	root := t.TempDir()
	for _, name := range names {
		writeBook(t, filepath.Join(root, name, "v01.cbz"), "")
	}
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Comics", Path: root})
	if err != nil {
		t.Fatal(err)
	}
	sources := &recordingSources{queries: map[string][]string{}, search: func(_ context.Context, source, query string) ([]*metadata.SeriesMetadata, int, error) {
		if source != "bangumi" {
			return nil, 0, errors.New("source down")
		}
		var out []*metadata.SeriesMetadata
		for n := 1; n <= 2; n++ {
			out = append(out, &metadata.SeriesMetadata{Title: fmt.Sprintf("%s %d", query, n), Summary: fmt.Sprintf("Summary %d", n), Publisher: fmt.Sprintf("Pub %d", n),
				Status: fmt.Sprintf("status %d", n), SourceID: n, SourceURL: fmt.Sprintf("https://bgm.tv/subject/%d", n), SiteRating: &metadata.SiteRating{Value: float64(5 + n), Scale: 10}})
		}
		return out, 2, nil
	}}
	process, err := bootstrap.Open(ctx, store, cfg, bootstrap.Options{Sources: api.ExternalSources{Metadata: sources.provider, Unthrottled: true}, Now: (&testClock{now: time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)}).Now})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(process.Close)
	router := chi.NewRouter()
	process.HTTP.SetupRoutes(router)
	server := httptest.NewServer(router)
	t.Cleanup(server.Close)
	h := &boundaryHarness{t: t, store: store, root: root, library: lib.ID, ids: map[string]int64{}, request: sourceHTTP(t, process), router: router}
	h.scan()
	for _, name := range names {
		var id int64
		if err = store.DB().QueryRowContext(ctx, `SELECT id FROM series WHERE name=?`, name).Scan(&id); err != nil {
			t.Fatalf("series %s: %v", name, err)
		}
		h.ids[name] = id
	}
	h.request("POST", "/system/batch-scrape", `{}`, 200)
	waitPrefetchRuns(t, h.request, "completed", 1)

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
	h.session, err = client.Connect(ctx, &mcp.StreamableClientTransport{Endpoint: server.URL + "/mcp", HTTPClient: &httpClient}, &mcp.ClientSessionOptions{ProtocolVersion: "2025-11-25"})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = h.session.Close() })
	return h
}

// scan runs a real library scan through the web API and waits for it to finish.
func (h *boundaryHarness) scan() {
	h.t.Helper()
	finished := func() int {
		var runs []struct {
			Type   string `json:"type"`
			Status string `json:"status"`
		}
		if e := json.Unmarshal(h.request("GET", "/system/tasks?limit=100", "", 200).Body.Bytes(), &runs); e != nil {
			h.t.Fatal(e)
		}
		n := 0
		for _, run := range runs {
			if strings.Contains(run.Type, "scan") && !strings.Contains(run.Type, "cover") && run.Status == "completed" {
				n++
			}
		}
		return n
	}
	before := finished()
	h.request("POST", "/libraries/"+strconv.FormatInt(h.library, 10)+"/scan", "", 200)
	deadline := time.Now().Add(30 * time.Second)
	for finished() == before {
		if time.Now().After(deadline) {
			h.t.Fatal("scan did not complete")
		}
		time.Sleep(20 * time.Millisecond)
	}
}

// callRaw calls a tool and returns the raw result.
func (h *boundaryHarness) callRaw(tool string, args map[string]any) *mcp.CallToolResult {
	h.t.Helper()
	res, err := h.session.CallTool(h.t.Context(), &mcp.CallToolParams{Name: tool, Arguments: args})
	if err != nil {
		h.t.Fatalf("%s: %v", tool, err)
	}
	return res
}

// call calls a tool that must succeed and decodes its JSON text copy into out.
func (h *boundaryHarness) call(tool string, args map[string]any, out any) {
	h.t.Helper()
	res := h.callRaw(tool, args)
	if res.IsError {
		h.t.Fatalf("%s failed: %+v", tool, res.Content)
	}
	for _, block := range res.Content {
		if text, ok := block.(*mcp.TextContent); ok {
			if e := json.Unmarshal([]byte(text.Text), out); e != nil {
				h.t.Fatalf("%s text %q: %v", tool, text.Text, e)
			}
			return
		}
	}
	h.t.Fatalf("%s has no text copy", tool)
}

func (h *boundaryHarness) submit(key string, verdicts ...map[string]any) submitView {
	h.t.Helper()
	var out submitView
	h.call("library_submit_identification_verdicts", map[string]any{"request_key": key, "verdicts": verdicts}, &out)
	return out
}

func (h *boundaryHarness) identifyVerdict(name, entry string) map[string]any {
	return map[string]any{"series_id": h.ids[name], "verdict": "identify", "identifications": []map[string]any{{"source": "bangumi", "entry_id": entry}}, "reason": "title matches"}
}

func (h *boundaryHarness) replace(key, name, entry string) correctionView {
	h.t.Helper()
	var out correctionView
	h.call("library_replace_identification", map[string]any{"request_key": key, "series_id": h.ids[name], "source": "bangumi", "entry_id": entry, "reason": "volume count matches"}, &out)
	return out
}

func (h *boundaryHarness) identity(name string) identificationView {
	h.t.Helper()
	var v identificationView
	if e := json.Unmarshal(h.request("GET", fmt.Sprintf("/series/%d/identification", h.ids[name]), "", 200).Body.Bytes(), &v); e != nil {
		h.t.Fatal(e)
	}
	return v
}

func (h *boundaryHarness) context(name string) seriesContextView {
	h.t.Helper()
	var v seriesContextView
	if e := json.Unmarshal(h.request("GET", fmt.Sprintf("/series/%d/context", h.ids[name]), "", 200).Body.Bytes(), &v); e != nil {
		h.t.Fatal(e)
	}
	return v
}

func (h *boundaryHarness) ownerPick(name, entry string) {
	h.t.Helper()
	h.request("POST", fmt.Sprintf("/identification/pending/%d/confirm", h.ids[name]), `{"source":"bangumi","entry_id":"`+entry+`"}`, 200)
}

func accepted(t *testing.T, what string, got submitView) {
	t.Helper()
	for _, r := range got.Results {
		if r.Outcome != "accepted" {
			t.Fatalf("%s: %+v", what, got)
		}
	}
}

func rejected(t *testing.T, what string, got submitView) {
	t.Helper()
	if len(got.Results) != 1 || got.Results[0].Outcome != "rejected" || got.Results[0].Reason == "" {
		t.Fatalf("%s should be rejected with a reason: %+v", what, got)
	}
}

// Adding a book with ComicInfo to an identified series keeps the fields its identification
// brought; a contradicting arrival puts it up for recheck, and the agent can no longer replace it.
func TestScanArrivalKeepsIdentifiedFields(t *testing.T) {
	h := newBoundaryHarness(t, "Alpha", "Bravo")
	accepted(t, "identify", h.submit("k1", h.identifyVerdict("Alpha", "1"), h.identifyVerdict("Bravo", "1")))
	before := h.context("Alpha").Series
	if before.Summary.String != "Summary 1" || before.Publisher.String != "Pub 1" || before.Status.String != "status 1" || !before.Rating.Valid {
		t.Fatalf("alpha after identification %+v", before)
	}
	// Fields an identification wrote say so instead of carrying a probability.
	var provenance struct {
		MetadataReview struct {
			Provenance []struct {
				FieldName  string  `json:"field_name"`
				Confidence float64 `json:"confidence"`
				Identified bool    `json:"identified"`
			} `json:"provenance"`
		} `json:"metadata_review"`
	}
	if err := json.Unmarshal(h.request("GET", fmt.Sprintf("/series/%d/context", h.ids["Alpha"]), "", 200).Body.Bytes(), &provenance); err != nil {
		t.Fatal(err)
	}
	if rows := provenance.MetadataReview.Provenance; len(rows) == 0 || !rows[0].Identified {
		t.Fatalf("identified provenance %+v", rows)
	}
	writeBook(t, filepath.Join(h.root, "Alpha", "v02.cbz"), "Alpha")
	writeBook(t, filepath.Join(h.root, "Bravo", "v02.cbz"), "Entirely Different Work")
	h.scan()
	after := h.context("Alpha").Series
	if after.Summary != before.Summary || after.Publisher != before.Publisher || after.Status != before.Status || after.Rating != before.Rating {
		t.Fatalf("scan arrival changed identified fields: before %+v after %+v", before, after)
	}
	if got := h.identity("Bravo").Status; got != "needs_recheck" {
		t.Fatalf("bravo status %s", got)
	}
	if got := h.replace("r-bravo", "Bravo", "2"); got.Outcome != "rejected" {
		t.Fatalf("replace on a needs-recheck series %+v", got)
	}
}

// The owner picking the entry an agent already identified makes it a human identification,
// whether through the pending page or by applying a proposal; the agent can no longer replace it.
func TestOwnerConfirmingAgentEntryMakesItHuman(t *testing.T) {
	h := newBoundaryHarness(t, "Alpha", "Bravo")
	accepted(t, "identify", h.submit("k1", h.identifyVerdict("Alpha", "1"), h.identifyVerdict("Bravo", "1")))
	h.ownerPick("Alpha", "1")
	if got := h.identity("Alpha").Identifications; len(got) != 1 || got[0].Confirmer != "human" || got[0].EntryID != "1" {
		t.Fatalf("alpha after owner pick %+v", got)
	}
	if got := h.replace("r-alpha", "Alpha", "2"); got.Outcome != "rejected" || !strings.Contains(got.Reason, "human") {
		t.Fatalf("agent replaced a human identification %+v", got)
	}
	if _, err := h.store.DB().ExecContext(t.Context(), `INSERT INTO metadata_reviews(series_id,provider,source_url,source_id,status,raw_payload) VALUES(?,'Bangumi','https://bgm.tv/subject/1',1,'pending','{}')`, h.ids["Bravo"]); err != nil {
		t.Fatal(err)
	}
	if _, err := h.store.DB().ExecContext(t.Context(), `UPDATE metadata_reviews SET status='applied', applied_at=CURRENT_TIMESTAMP WHERE series_id=?`, h.ids["Bravo"]); err != nil {
		t.Fatal(err)
	}
	if got := h.identity("Bravo").Identifications; len(got) != 1 || got[0].Confirmer != "human" {
		t.Fatalf("bravo after applied proposal %+v", got)
	}
	if got := h.replace("r-bravo", "Bravo", "2"); got.Outcome != "rejected" {
		t.Fatalf("agent replaced a proposal-confirmed identification %+v", got)
	}
}

// Agents submit verdicts only for unprocessed series or series they hold a lease on, and replace
// identifications only on identified series; series before a human are refused.
func TestAgentWritesRespectIdentificationStatus(t *testing.T) {
	h := newBoundaryHarness(t, "Alpha", "Bravo", "Charlie")
	// Alpha goes before a human and stays there.
	accepted(t, "report", h.submit("k1", map[string]any{"series_id": h.ids["Alpha"], "verdict": "report", "category": "ambiguous_candidates", "reason": "two editions fit"}))
	if got := h.identity("Alpha").Status; got != "needs_human" {
		t.Fatalf("alpha status %s", got)
	}
	rejected(t, "identify needs-human", h.submit("k2", h.identifyVerdict("Alpha", "1")))
	// Bravo is identified and not leased to this agent: a new verdict is refused.
	accepted(t, "identify", h.submit("k3", h.identifyVerdict("Bravo", "1")))
	rejected(t, "verdict on identified", h.submit("k4", map[string]any{"series_id": h.ids["Bravo"], "verdict": "not_found", "reason": "nothing fits"}))
	// An identified series before a human cannot have its identification replaced.
	if _, err := h.store.DB().ExecContext(t.Context(), `INSERT INTO series_identification_reports(series_id,category,blocks_identification,reason,reporter_user_id,credential_id,created_at) VALUES(?,'ambiguous_candidates',1,'two editions fit',1,'',CURRENT_TIMESTAMP)`, h.ids["Bravo"]); err != nil {
		t.Fatal(err)
	}
	if got := h.identity("Bravo").Status; got != "needs_human" {
		t.Fatalf("bravo status %s", got)
	}
	if got := h.replace("r-bravo", "Bravo", "2"); got.Outcome != "rejected" {
		t.Fatalf("replace on a needs-human series %+v", got)
	}
	var filed struct {
		Filed bool `json:"filed"`
	}
	// Charlie is human-confirmed and challenged: needs recheck.
	h.ownerPick("Charlie", "1")
	h.call("library_report_series_issue", map[string]any{"series_id": h.ids["Charlie"], "category": "challenged_human_identification", "reason": "volume count matches entry 2"}, &filed)
	if got := h.identity("Charlie").Status; got != "needs_recheck" {
		t.Fatalf("charlie status %s", got)
	}
	rejected(t, "verdict on needs-recheck", h.submit("k5", h.identifyVerdict("Charlie", "2")))
	if got := h.identity("Charlie").Identifications; len(got) != 1 || got[0].EntryID != "1" || got[0].Confirmer != "human" {
		t.Fatalf("charlie changed %+v", got)
	}
}

// Retrying a request key after a transient failure does not repeat the verdicts that succeeded.
func TestSubmitRetryAfterTransientFailureKeepsOneReport(t *testing.T) {
	h := newBoundaryHarness(t, "Alpha", "Bravo")
	ctx := t.Context()
	if _, err := h.store.DB().ExecContext(ctx, fmt.Sprintf(`CREATE TRIGGER fail_once BEFORE INSERT ON series_identifications WHEN NEW.series_id=%d BEGIN SELECT RAISE(ABORT,'transient'); END`, h.ids["Bravo"])); err != nil {
		t.Fatal(err)
	}
	note := map[string]any{"series_id": h.ids["Alpha"], "verdict": "report", "category": "suspected_duplicate", "reason": "same work as another series"}
	first := h.submit("k1", note, h.identifyVerdict("Bravo", "1"))
	if first.Results[0].Outcome != "accepted" || first.Results[1].Outcome != "rejected" {
		t.Fatalf("first attempt %+v", first)
	}
	if _, err := h.store.DB().ExecContext(ctx, `DROP TRIGGER fail_once`); err != nil {
		t.Fatal(err)
	}
	second := h.submit("k1", note, h.identifyVerdict("Bravo", "1"))
	accepted(t, "retry", second)
	if third := h.submit("k1", note, h.identifyVerdict("Bravo", "1")); fmt.Sprint(third) != fmt.Sprint(second) {
		t.Fatalf("replay %+v != %+v", third, second)
	}
	var page pendingPageView
	if err := json.Unmarshal(h.request("GET", "/identification/pending?category=suspected_duplicate", "", 200).Body.Bytes(), &page); err != nil {
		t.Fatal(err)
	}
	if len(page.Items) != 1 || len(page.Items[0].Reports) != 1 {
		t.Fatalf("retry repeated the report: %+v", page.Items)
	}
}

// Receipts an agent may undo: its own, each receipt of a replacement on its own; never the
// supplementation a human confirmation left.
func TestAgentUndoesOnlyAgentReceipts(t *testing.T) {
	h := newBoundaryHarness(t, "Alpha", "Bravo")
	accepted(t, "identify", h.submit("k1", h.identifyVerdict("Alpha", "1")))
	replaced := h.replace("r-alpha", "Alpha", "2")
	if replaced.Outcome != "accepted" || replaced.Withdrawal == nil || replaced.Supplement == nil {
		t.Fatalf("replace %+v", replaced)
	}
	var undone struct {
		Outcome string `json:"outcome"`
	}
	h.call("library_undo_metadata_operation", map[string]any{"request_key": "u-supplement", "operation_id": replaced.Supplement.ID}, &undone)
	if undone.Outcome != "changed" {
		t.Fatalf("undo supplement %s", undone.Outcome)
	}
	h.call("library_undo_metadata_operation", map[string]any{"request_key": "u-withdrawal", "operation_id": replaced.Withdrawal.ID}, &undone)
	if got := h.context("Alpha").Series.Publisher.String; undone.Outcome != "changed" || got != "Pub 1" {
		t.Fatalf("undo withdrawal %s, publisher %q", undone.Outcome, got)
	}

	h.ownerPick("Bravo", "1")
	var page struct {
		Operations []struct {
			ID string `json:"id"`
		} `json:"operations"`
	}
	h.call("library_list_metadata_operations", map[string]any{"series_id": h.ids["Bravo"]}, &page)
	if len(page.Operations) == 0 {
		t.Fatal("owner pick left no receipt")
	}
	for _, op := range page.Operations {
		res := h.callRaw("library_undo_metadata_operation", map[string]any{"request_key": "u-" + op.ID, "operation_id": op.ID})
		if !res.IsError {
			t.Fatalf("agent undid a human receipt %s: %+v", op.ID, res.Content)
		}
	}
	if got := h.context("Bravo").Series.Publisher.String; got != "Pub 1" {
		t.Fatalf("bravo publisher %q", got)
	}
}

// The identification filter of the library browse is the owner's; a reader's search ignores it.
func TestReaderSearchIgnoresIdentificationFilter(t *testing.T) {
	h := newBoundaryHarness(t, "Alpha", "Bravo")
	accepted(t, "identify", h.submit("k1", h.identifyVerdict("Alpha", "1")))
	h.request("POST", "/users", `{"username":"reader","password":"initial-pass"}`, 200)
	var cookie *http.Cookie
	var csrf string
	send := func(method, path, body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, "/api"+path, strings.NewReader(body))
		if cookie != nil {
			r.AddCookie(cookie)
			r.Header.Set("X-CSRF-Token", csrf)
		}
		w := httptest.NewRecorder()
		h.router.ServeHTTP(w, r)
		if w.Code != 200 {
			t.Fatalf("%s %s: %d %s", method, path, w.Code, w.Body)
		}
		var session struct {
			CSRF string `json:"csrf_token"`
		}
		if json.Unmarshal(w.Body.Bytes(), &session) == nil && session.CSRF != "" {
			cookie, csrf = w.Result().Cookies()[0], session.CSRF
		}
		return w
	}
	send("POST", "/auth/login", `{"username":"reader","password":"initial-pass"}`)
	send("POST", "/auth/change-password", `{"current_password":"initial-pass","new_password":"readerpass"}`)
	var page struct {
		Items []struct {
			Name string `json:"name"`
		} `json:"items"`
	}
	if err := json.Unmarshal(send("GET", fmt.Sprintf("/series/search?libraryId=%d&identification=identified", h.library), "").Body.Bytes(), &page); err != nil {
		t.Fatal(err)
	}
	if len(page.Items) != 2 {
		t.Fatalf("reader search filtered by identification: %+v", page.Items)
	}
}
