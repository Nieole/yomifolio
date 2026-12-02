// These tests guard the owner's own identifications from the web: picking an entry in a source's
// manual search records an owner-confirmed identification and supplements the series by the
// identification policy instead of queueing a proposal, and picking another entry of an identified
// source replaces that identification, excluding the old entry and taking back what it brought.

package bootstrap_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"yomifolio/internal/application/delegated"
	"yomifolio/internal/database"
	"yomifolio/internal/metadata"
	"yomifolio/internal/task"
)

// ownerPick mirrors the response of the owner's identification route.
type ownerPick struct {
	Identification seriesIdentification `json:"identification"`
	Replaced       *struct {
		Source  string `json:"source"`
		EntryID string `json:"entry_id"`
	} `json:"replaced"`
	LiftedExclusion bool   `json:"lifted_exclusion"`
	RetractionID    string `json:"retraction_id"`
	OperationID     string `json:"operation_id"`
}

// manualSearch runs the series' manual search on one source, as the search dialog does, and
// returns the results it lists.
func (w *identificationWeb) manualSearch(series int64, source, query string) []json.RawMessage {
	w.t.Helper()
	var out struct {
		Results []json.RawMessage `json:"results"`
	}
	w.call("GET", fmt.Sprintf("/api/series/%d/scrape-search?provider=%s&q=%s", series, source, url.QueryEscape(query)), http.StatusOK, &out)
	return out.Results
}

// pickEntry records the owner's pick of one manual search result for the series.
func (w *identificationWeb) pickEntry(series int64, source string, result json.RawMessage, want int) ownerPick {
	w.t.Helper()
	body, _ := json.Marshal(map[string]json.RawMessage{"result": result})
	rec := w.raw("PUT", fmt.Sprintf("/api/identification/series/%d/conclusions/%s", series, source), string(body))
	if rec.Code != want {
		w.t.Fatalf("pick %s for series %d: %d %s", source, series, rec.Code, rec.Body)
	}
	var out ownerPick
	if want == http.StatusOK {
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			w.t.Fatal(err)
		}
	}
	return out
}

// reviewCount counts the proposals of every status a series has.
func reviewCount(t *testing.T, store database.Store, series int64) int {
	t.Helper()
	var n int
	if err := store.DB().QueryRow(`SELECT COUNT(*) FROM metadata_reviews WHERE series_id = ?`, series).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func TestOwnerPickInManualSearchIdentifiesAndSupplementsTheSeries(t *testing.T) {
	store, cfg := fixture(t)
	unpaced(t, cfg)
	library := newPrefetchLibrary(t, store, "Manual")
	id := library.series("Title 1", "", "01.cbz")
	setSeries(t, store, id, func(p *database.UpdateSeriesMetadataParams) {
		p.Title, p.LockedFields = sqlText("Title 1"), sqlText("title")
	})
	sources := &recordingSources{answer: catalogue(map[string]map[string]*metadata.SeriesMetadata{
		"bangumi": {"Monster": {Title: "怪物", OriginalTitle: "MONSTER", Summary: "Source summary", Publisher: "Shogakukan", SourceID: 7, SourceURL: "https://bgm.tv/subject/7"}},
	})}
	web := openClaimWeb(t, store, cfg, sources, &handClock{now: time.Date(2026, 3, 1, 9, 0, 0, 0, time.UTC)})

	results := web.manualSearch(id, "bangumi", "Monster")
	if len(results) != 1 {
		t.Fatalf("manual search results %s", results)
	}
	pick := web.pickEntry(id, "bangumi", results[0], http.StatusOK)

	got := pick.Identification
	if got.Status != "identified" || len(got.Conclusions) != 1 {
		t.Fatalf("identification after the pick %+v", got)
	}
	c := got.Conclusions[0]
	if c.Source != "bangumi" || c.EntryID != "7" || c.EntryURL != "https://bgm.tv/subject/7" || c.Title != "怪物" || c.Confirmer.Kind != "owner" || c.Confirmer.UserID != 1 {
		t.Fatalf("owner conclusion %+v", c)
	}
	if pick.OperationID == "" || pick.Replaced != nil || pick.RetractionID != "" {
		t.Fatalf("pick receipts %+v", pick)
	}
	if again := web.identification(id); again.Status != "identified" || len(again.Conclusions) != 1 {
		t.Fatalf("stored identification %+v", again)
	}
	// The pick supplements by the identification policy: the directory-name placeholder takes the
	// source title under its lock, and empty fields fill. No proposal is queued for review.
	series := web.series(id)
	if textOf(series.Title) != "怪物" || textOf(series.LockedFields) != "title" || textOf(series.Summary) != "Source summary" || textOf(series.Publisher) != "Shogakukan" {
		t.Fatalf("series after the pick %+v", series)
	}
	if n := reviewCount(t, store, id); n != 0 {
		t.Fatalf("the pick queued %d proposals", n)
	}
}

// seriesLinks reads the source links the series page shows, by link name.
func (w *identificationWeb) seriesLinks(id int64) map[string]string {
	w.t.Helper()
	var view struct {
		Links []struct {
			Name string `json:"name"`
			URL  string `json:"url"`
		} `json:"links"`
	}
	w.call("GET", fmt.Sprintf("/api/series/%d/context", id), http.StatusOK, &view)
	out := map[string]string{}
	for _, l := range view.Links {
		out[l.Name] = l.URL
	}
	return out
}

// ownerReceipt reads one metadata operation receipt as the owner's operations page does.
func (w *identificationWeb) ownerReceipt(id string) receipt {
	w.t.Helper()
	var out receipt
	w.call("GET", "/api/mcp/operations/"+id, http.StatusOK, &out)
	return out
}

func TestOwnerReplacingAnIdentificationExcludesTheOldEntryAndTakesBackWhatItBrought(t *testing.T) {
	store, cfg := fixture(t)
	unpaced(t, cfg)
	library := newPrefetchLibrary(t, store, "Replace")
	id := library.series("Title 1", "", "01.cbz")
	setSeries(t, store, id, func(p *database.UpdateSeriesMetadataParams) {
		p.Title, p.LockedFields = sqlText("Title 1"), sqlText("title")
	})
	sources := &recordingSources{answer: catalogue(map[string]map[string]*metadata.SeriesMetadata{
		"bangumi": {
			"Title 1": {Title: "错的作品", Summary: "Wrong summary", Publisher: "Wrong publisher", SiteRating: &metadata.SiteRating{Value: 6, Scale: 10},
				Authors: []metadata.SeriesAuthor{{Name: "Wrong Writer", Role: "Writer"}}, SourceID: 1, SourceURL: "https://bgm.tv/subject/1"},
			"Monster": {Title: "怪物", Summary: "Right summary", Publisher: "Shogakukan", SiteRating: &metadata.SiteRating{Value: 9, Scale: 10},
				Authors: []metadata.SeriesAuthor{{Name: "Urasawa", Role: "Writer"}}, SourceID: 7, SourceURL: "https://bgm.tv/subject/7"},
		},
	})}
	web := openClaimWeb(t, store, cfg, sources, &handClock{now: time.Date(2026, 3, 1, 9, 0, 0, 0, time.UTC)})
	if _, run := web.prefetch("{}"); run.Status != task.StatusCompleted {
		t.Fatalf("prefetch run %+v", run)
	}
	agent := web.mainLoopAgent(cfg, 1, []int64{library.lib.ID}, []string{delegated.Read, delegated.MetadataWrite})
	agent.identifyAll("identify", map[int64][]string{id: {"bangumi:1"}})
	// The owner rewrites the summary the wrong entry brought; that value is now the owner's.
	setSeries(t, store, id, func(p *database.UpdateSeriesMetadataParams) { p.Summary = sqlText("Owner summary") })

	pick := web.pickEntry(id, "bangumi", web.manualSearch(id, "bangumi", "Monster")[0], http.StatusOK)

	if pick.Replaced == nil || pick.Replaced.Source != "bangumi" || pick.Replaced.EntryID != "1" || pick.RetractionID == "" || pick.OperationID == "" {
		t.Fatalf("replacement %+v", pick)
	}
	got := pick.Identification
	if got.Status != "identified" || len(got.Conclusions) != 1 || got.Conclusions[0].EntryID != "7" || got.Conclusions[0].Confirmer.Kind != "owner" {
		t.Fatalf("identification after the replacement %+v", got)
	}
	if len(got.Excluded) != 1 || got.Excluded[0].Source != "bangumi" || got.Excluded[0].EntryID != "1" || got.Excluded[0].Title != "错的作品" {
		t.Fatalf("the replaced entry is not excluded: %+v", got.Excluded)
	}
	// What the wrong entry brought and nobody touched is taken back and supplemented from the new
	// entry; the summary the owner rewrote stays.
	series := web.series(id)
	if textOf(series.Title) != "怪物" || textOf(series.LockedFields) != "title" || textOf(series.Summary) != "Owner summary" ||
		textOf(series.Publisher) != "Shogakukan" || numberOf(series.Rating) != 9 {
		t.Fatalf("series after the replacement %+v", series)
	}
	if authors := web.seriesAuthors(id); len(authors) != 1 || !authors["Urasawa/Writer"] {
		t.Fatalf("authors after the replacement %v", authors)
	}
	if links := web.seriesLinks(id); len(links) != 1 || links["Bangumi"] != "https://bgm.tv/subject/7" {
		t.Fatalf("links after the replacement %v", links)
	}
	retraction := web.ownerReceipt(pick.RetractionID)
	if retraction.Kind != "enrich" || retraction.Outcome != "changed" || !retraction.changed("title") || !retraction.changed("publisher") ||
		!retraction.changed("rating") || !retraction.changed("authors") || !retraction.changed("source_links") || retraction.changed("summary") {
		t.Fatalf("retraction receipt %+v", retraction)
	}
	// The excluded entry no longer reaches an agent.
	if evidence := web.evidence(id); evidence != nil {
		for _, c := range evidence.Candidates {
			if c.ID == "bangumi:1" {
				t.Fatalf("the excluded entry is still evidence: %+v", evidence.Candidates)
			}
		}
	}
}

func TestOwnerPickOfAnExcludedEntryLiftsTheExclusion(t *testing.T) {
	store, cfg := fixture(t)
	unpaced(t, cfg)
	library := newPrefetchLibrary(t, store, "Lifted")
	id := library.series("Title 1", "", "01.cbz")
	historicalProposal(t, store, id, "Bangumi", 9, "https://bgm.tv/subject/9", `{"Title":"否决过的作品"}`, "rejected")
	sources := &recordingSources{answer: catalogue(map[string]map[string]*metadata.SeriesMetadata{
		"bangumi": {"Title 1": {Title: "否决过的作品", Summary: "Source summary", SourceID: 9, SourceURL: "https://bgm.tv/subject/9"}},
	})}
	web := openClaimWeb(t, store, cfg, sources, &handClock{now: time.Date(2026, 3, 1, 9, 0, 0, 0, time.UTC)})
	if got := web.identification(id); len(got.Excluded) != 1 || got.Excluded[0].EntryID != "9" {
		t.Fatalf("history left no exclusion %+v", got)
	}

	// The owner's own pick is the latest human decision on the entry: the exclusion goes and the
	// entry identifies the series.
	pick := web.pickEntry(id, "bangumi", web.manualSearch(id, "bangumi", "Title 1")[0], http.StatusOK)

	got := pick.Identification
	if !pick.LiftedExclusion || got.Status != "identified" || len(got.Conclusions) != 1 || got.Conclusions[0].EntryID != "9" || got.Conclusions[0].Confirmer.Kind != "owner" || len(got.Excluded) != 0 {
		t.Fatalf("identification after picking the excluded entry %+v", got)
	}
	if series := web.series(id); textOf(series.Summary) != "Source summary" {
		t.Fatalf("series after picking the excluded entry %+v", series)
	}
}

func TestOwnerReplacementKeepsWhatOtherSourcesBroughtAndRecomputesTheRating(t *testing.T) {
	store, cfg := fixture(t)
	unpaced(t, cfg)
	library := newPrefetchLibrary(t, store, "Sources")
	id := library.series("Title 1", "", "01.cbz")
	sources := &recordingSources{answer: catalogue(map[string]map[string]*metadata.SeriesMetadata{
		"bangumi": {
			"Title 1": {Title: "错的作品", Summary: "Wrong summary", SiteRating: &metadata.SiteRating{Value: 6, Scale: 10}, SourceID: 1, SourceURL: "https://bgm.tv/subject/1"},
			"Monster": {Title: "怪物", Summary: "Right summary", SiteRating: &metadata.SiteRating{Value: 9, Scale: 10}, SourceID: 7, SourceURL: "https://bgm.tv/subject/7"},
		},
		"anilist": {"Monster": {Title: "Monster", Publisher: "Viz", SiteRating: &metadata.SiteRating{Value: 80, Scale: 100}, SourceID: 5, SourceURL: "https://anilist.co/manga/5"}},
	})}
	web := openClaimWeb(t, store, cfg, sources, &handClock{now: time.Date(2026, 3, 1, 9, 0, 0, 0, time.UTC)})
	if _, run := web.prefetch("{}"); run.Status != task.StatusCompleted {
		t.Fatalf("prefetch run %+v", run)
	}
	agent := web.mainLoopAgent(cfg, 1, []int64{library.lib.ID}, []string{delegated.Read, delegated.MetadataWrite})
	agent.identifyAll("identify", map[int64][]string{id: {"bangumi:1"}})

	// A pick of another source adds to the identification: the formula rating, still untouched,
	// is computed again over both sources.
	added := web.pickEntry(id, "anilist", web.manualSearch(id, "anilist", "Monster")[0], http.StatusOK)
	if added.Replaced != nil || len(added.Identification.Conclusions) != 2 {
		t.Fatalf("adding a source %+v", added)
	}
	if series := web.series(id); numberOf(series.Rating) != 7 || textOf(series.Publisher) != "Viz" {
		t.Fatalf("series with two sources %+v", series)
	}

	// Replacing the wrong Bangumi entry takes back the values it brought, even those a later
	// supplementation built on, and supplements again from every source now identified.
	replaced := web.pickEntry(id, "bangumi", web.manualSearch(id, "bangumi", "Monster")[0], http.StatusOK)
	if replaced.Replaced == nil || replaced.Replaced.EntryID != "1" {
		t.Fatalf("replacement %+v", replaced)
	}
	series := web.series(id)
	if textOf(series.Title) != "怪物" || textOf(series.Summary) != "Right summary" || textOf(series.Publisher) != "Viz" || numberOf(series.Rating) != 8.5 {
		t.Fatalf("series after the replacement %+v", series)
	}
	want := map[string]string{"Bangumi": "https://bgm.tv/subject/7", "AniList": "https://anilist.co/manga/5"}
	if links := web.seriesLinks(id); !reflect.DeepEqual(links, want) {
		t.Fatalf("links after the replacement %v want %v", links, want)
	}
}

// openEscalations reads the classes and categories of the series' open escalations.
func (w *identificationWeb) openEscalations(series int64) []string {
	w.t.Helper()
	var out struct {
		Escalations []struct {
			Class    string `json:"class"`
			Category string `json:"category"`
		} `json:"escalations"`
	}
	w.call("GET", fmt.Sprintf("/api/identification/series/%d", series), http.StatusOK, &out)
	var open []string
	for _, e := range out.Escalations {
		open = append(open, e.Class+"/"+e.Category)
	}
	return open
}

func TestOwnerPickSettlesTheSeriesEscalationsButKeepsItsNotes(t *testing.T) {
	store, cfg := fixture(t)
	unpaced(t, cfg)
	library := newPrefetchLibrary(t, store, "Escalated")
	id := library.series("Title 1", "", "01.cbz")
	sources := &recordingSources{answer: catalogue(map[string]map[string]*metadata.SeriesMetadata{
		"bangumi": {"Title 1": {Title: "怪物", SourceID: 7, SourceURL: "https://bgm.tv/subject/7"}},
	})}
	web := openClaimWeb(t, store, cfg, sources, &handClock{now: time.Date(2026, 3, 1, 9, 0, 0, 0, time.UTC)})
	if _, run := web.prefetch("{}"); run.Status != task.StatusCompleted {
		t.Fatalf("prefetch run %+v", run)
	}
	agent := web.mainLoopAgent(cfg, 1, []int64{library.lib.ID}, []string{delegated.Read, delegated.MetadataWrite})
	batch := agent.claim(map[string]any{})
	results := agent.submit("escalate", batch.LeaseID,
		escalateVerdict(id, "suspected_duplicate", "another series holds the same books"))
	wantResult(t, results[0], id, true, "unprocessed")
	results = agent.submit("escalate-2", batch.LeaseID, escalateVerdict(id, "ambiguous_candidates", "two candidates read the same"))
	wantResult(t, results[0], id, true, "awaiting_owner")

	pick := web.pickEntry(id, "bangumi", web.manualSearch(id, "bangumi", "Title 1")[0], http.StatusOK)

	if pick.Identification.Status != "identified" {
		t.Fatalf("status after the owner's pick %+v", pick.Identification)
	}
	if open := web.openEscalations(id); !reflect.DeepEqual(open, []string{"note/suspected_duplicate"}) {
		t.Fatalf("open escalations after the pick %v", open)
	}
	// The lease the agent held answers nothing any more: the owner decided the series.
	late := agent.submit("late", batch.LeaseID, identifyVerdict(id, "the titles match", "bangumi:7"))
	wantResult(t, late[0], id, false, "not_unprocessed")
}

func TestOwnerPickOfTheIdentifiedEntryMakesItTheOwners(t *testing.T) {
	store, cfg := fixture(t)
	unpaced(t, cfg)
	library := newPrefetchLibrary(t, store, "Confirm")
	id := library.series("Title 1", "", "01.cbz")
	sources := &recordingSources{answer: catalogue(map[string]map[string]*metadata.SeriesMetadata{
		"bangumi": {"Title 1": {Title: "怪物", Summary: "Source summary", SourceID: 7, SourceURL: "https://bgm.tv/subject/7"}},
	})}
	web := openClaimWeb(t, store, cfg, sources, &handClock{now: time.Date(2026, 3, 1, 9, 0, 0, 0, time.UTC)})
	if _, run := web.prefetch("{}"); run.Status != task.StatusCompleted {
		t.Fatalf("prefetch run %+v", run)
	}
	agent := web.mainLoopAgent(cfg, 1, []int64{library.lib.ID}, []string{delegated.Read, delegated.MetadataWrite})
	agent.identifyAll("identify", map[int64][]string{id: {"bangumi:7"}})

	pick := web.pickEntry(id, "bangumi", web.manualSearch(id, "bangumi", "Title 1")[0], http.StatusOK)

	got := pick.Identification
	if pick.Replaced != nil || pick.RetractionID != "" || len(got.Excluded) != 0 || len(got.Conclusions) != 1 ||
		got.Conclusions[0].EntryID != "7" || got.Conclusions[0].Confirmer.Kind != "owner" {
		t.Fatalf("confirming the identified entry %+v", pick)
	}
	if series := web.series(id); textOf(series.Title) != "怪物" || textOf(series.Summary) != "Source summary" {
		t.Fatalf("series after confirming %+v", series)
	}
}

func TestOwnerPickOnAnOwnerReviewedSeriesLeavesItsMetadataAlone(t *testing.T) {
	store, cfg := fixture(t)
	unpaced(t, cfg)
	library := newPrefetchLibrary(t, store, "Reviewed")
	id := library.series("Title 1", "", "01.cbz")
	sources := &recordingSources{answer: catalogue(map[string]map[string]*metadata.SeriesMetadata{
		"bangumi": {"Title 1": {Title: "怪物", Summary: "Source summary", SourceID: 7, SourceURL: "https://bgm.tv/subject/7"}},
	})}
	web := openClaimWeb(t, store, cfg, sources, &handClock{now: time.Date(2026, 3, 1, 9, 0, 0, 0, time.UTC)})
	web.call("PUT", fmt.Sprintf("/api/identification/series/%d/owner-review", id), http.StatusOK, nil)

	pick := web.pickEntry(id, "bangumi", web.manualSearch(id, "bangumi", "Title 1")[0], http.StatusOK)

	if pick.Identification.Status != "owner_reviewed" || len(pick.Identification.Conclusions) != 1 || pick.OperationID != "" {
		t.Fatalf("pick on an owner-reviewed series %+v", pick)
	}
	if series := web.series(id); series.Title != nil || series.Summary != nil {
		t.Fatalf("the pick supplemented an owner-reviewed series %+v", series)
	}
}

func TestOwnerPickRefusesWhatIsNoIdentification(t *testing.T) {
	store, cfg := fixture(t)
	unpaced(t, cfg)
	library := newPrefetchLibrary(t, store, "Refused")
	id := library.series("Title 1", "", "01.cbz")
	web := openClaimWeb(t, store, cfg, &recordingSources{answer: catalogue(nil)}, &handClock{now: time.Date(2026, 3, 1, 9, 0, 0, 0, time.UTC)})
	entry := json.RawMessage(`{"Title":"怪物","SourceID":7,"SourceURL":"https://bgm.tv/subject/7"}`)

	// A model's answer names no catalogue entry, and a result has to name the entry it is.
	web.pickEntry(id, "llm", entry, http.StatusBadRequest)
	web.pickEntry(id, "bangumi", json.RawMessage(`{"Title":"怪物"}`), http.StatusBadRequest)
	web.pickEntry(id, "bangumi", json.RawMessage(`{"Title":"怪物","SourceID":7,"Rating":11}`), http.StatusBadRequest)
	if rec := web.raw("PUT", fmt.Sprintf("/api/identification/series/%d/conclusions/bangumi", id), `{}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("pick without a result: %d %s", rec.Code, rec.Body)
	}
	web.pickEntry(999999, "bangumi", entry, http.StatusNotFound)
	if got := web.identification(id); got.Status != "unprocessed" || len(got.Conclusions) != 0 {
		t.Fatalf("a refused pick changed the identification %+v", got)
	}

	if rec := web.raw("POST", "/api/users", `{"username":"reader","password":"initialpass"}`); rec.Code != http.StatusCreated {
		t.Fatalf("create reader %d %s", rec.Code, rec.Body)
	}
	web.loginAs("reader", "initialpass")
	if rec := web.raw("POST", "/api/auth/change-password", `{"current_password":"initialpass","new_password":"readerpass"}`); rec.Code != http.StatusOK {
		t.Fatalf("change password %d %s", rec.Code, rec.Body)
	}
	web.loginAs("reader", "readerpass")
	web.pickEntry(id, "bangumi", entry, http.StatusForbidden)
}

// browse lists the ids of the library's series the library page shows for a query.
func (w *identificationWeb) browse(library int64, query string, want int) []int64 {
	w.t.Helper()
	rec := w.raw("GET", fmt.Sprintf("/api/series/search?libraryId=%d&%s", library, query), "")
	if rec.Code != want {
		w.t.Fatalf("browse %s: %d %s", query, rec.Code, rec.Body)
	}
	var out struct {
		Items []struct {
			ID int64 `json:"id"`
		} `json:"items"`
		Total int `json:"total"`
	}
	if want != http.StatusOK {
		return nil
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		w.t.Fatal(err)
	}
	ids := []int64{}
	for _, item := range out.Items {
		ids = append(ids, item.ID)
	}
	if out.Total != len(ids) {
		w.t.Fatalf("browse %s: total %d for %v", query, out.Total, ids)
	}
	return ids
}

func TestLibraryBrowsingFiltersByIdentificationStatus(t *testing.T) {
	store, cfg := fixture(t)
	unpaced(t, cfg)
	library := newPrefetchLibrary(t, store, "Browse")
	identified := library.series("Alpha One", "", "01.cbz")
	unprocessed := library.series("Alpha Two", "", "01.cbz")
	reviewed := library.series("Beta", "", "01.cbz")
	sources := &recordingSources{answer: catalogue(map[string]map[string]*metadata.SeriesMetadata{
		"bangumi": {"Alpha": {Title: "Alpha", SourceID: 7, SourceURL: "https://bgm.tv/subject/7"}},
	})}
	web := openClaimWeb(t, store, cfg, sources, &handClock{now: time.Date(2026, 3, 1, 9, 0, 0, 0, time.UTC)})
	web.pickEntry(identified, "bangumi", web.manualSearch(identified, "bangumi", "Alpha")[0], http.StatusOK)
	web.call("PUT", fmt.Sprintf("/api/identification/series/%d/owner-review", reviewed), http.StatusOK, nil)
	lib := library.lib.ID

	for status, want := range map[string][]int64{
		"identified":     {identified},
		"unprocessed":    {unprocessed},
		"owner_reviewed": {reviewed},
		"not_found":      {},
	} {
		if got := web.browse(lib, "identification="+status, http.StatusOK); !reflect.DeepEqual(got, want) {
			t.Fatalf("identification=%s lists %v want %v", status, got, want)
		}
	}
	// The status combines with the other conditions of the library page.
	if got := web.browse(lib, "identification=unprocessed&q=Beta", http.StatusOK); len(got) != 0 {
		t.Fatalf("unprocessed series named Beta %v", got)
	}
	if got := web.browse(lib, "identification=identified&q=Alpha", http.StatusOK); !reflect.DeepEqual(got, []int64{identified}) {
		t.Fatalf("identified series named Alpha %v", got)
	}
	if got := web.browse(lib, "", http.StatusOK); len(got) != 3 {
		t.Fatalf("unfiltered library %v", got)
	}
	web.browse(lib, "identification=matched", http.StatusBadRequest)

	// Identification is the owner's business: a regular account cannot filter by it.
	if rec := web.raw("POST", "/api/users", `{"username":"reader","password":"initialpass"}`); rec.Code != http.StatusCreated {
		t.Fatalf("create reader %d %s", rec.Code, rec.Body)
	}
	web.loginAs("reader", "initialpass")
	if rec := web.raw("POST", "/api/auth/change-password", `{"current_password":"initialpass","new_password":"readerpass"}`); rec.Code != http.StatusOK {
		t.Fatalf("change password %d %s", rec.Code, rec.Body)
	}
	web.loginAs("reader", "readerpass")
	web.browse(lib, "identification=identified", http.StatusForbidden)
	if got := web.browse(lib, "", http.StatusOK); len(got) != 3 {
		t.Fatalf("regular account's library %v", got)
	}
}

// ownerWithdrawal mirrors the response of withdrawing one source's identification.
type ownerWithdrawal struct {
	Identification seriesIdentification `json:"identification"`
	Withdrawn      struct {
		Source  string `json:"source"`
		EntryID string `json:"entry_id"`
	} `json:"withdrawn"`
	RetractionID string `json:"retraction_id"`
	OperationID  string `json:"operation_id"`
}

// withdrawIdentification withdraws the series' identification with one source, as the series
// page does.
func (w *identificationWeb) withdrawIdentification(series int64, source string, want int) ownerWithdrawal {
	w.t.Helper()
	var out ownerWithdrawal
	if want != http.StatusOK {
		w.call("DELETE", fmt.Sprintf("/api/identification/series/%d/conclusions/%s", series, source), want, nil)
		return out
	}
	w.call("DELETE", fmt.Sprintf("/api/identification/series/%d/conclusions/%s", series, source), want, &out)
	return out
}

func TestOwnerWithdrawingTheOnlyIdentificationHandsTheSeriesBackToTheAgents(t *testing.T) {
	store, cfg := fixture(t)
	unpaced(t, cfg)
	library := newPrefetchLibrary(t, store, "Withdraw")
	id := library.series("Title 1", "", "01.cbz")
	setSeries(t, store, id, func(p *database.UpdateSeriesMetadataParams) {
		p.Title, p.LockedFields = sqlText("Title 1"), sqlText("title")
	})
	wrong := &metadata.SeriesMetadata{Title: "错的作品", Summary: "Wrong summary", SiteRating: &metadata.SiteRating{Value: 6, Scale: 10}, SourceID: 1, SourceURL: "https://bgm.tv/subject/1"}
	right := &metadata.SeriesMetadata{Title: "怪物", Summary: "Right summary", SourceID: 7, SourceURL: "https://bgm.tv/subject/7"}
	sources := &recordingSources{answer: func(source, query string) ([]*metadata.SeriesMetadata, error) {
		if source != "bangumi" {
			return nil, nil
		}
		w, r := *wrong, *right
		return []*metadata.SeriesMetadata{&w, &r}, nil
	}}
	web := openClaimWeb(t, store, cfg, sources, &handClock{now: time.Date(2026, 3, 1, 9, 0, 0, 0, time.UTC)})
	if _, run := web.prefetch("{}"); run.Status != task.StatusCompleted {
		t.Fatalf("prefetch run %+v", run)
	}
	agent := web.mainLoopAgent(cfg, 1, []int64{library.lib.ID}, []string{delegated.Read, delegated.MetadataWrite})
	agent.identifyAll("identify", map[int64][]string{id: {"bangumi:1"}})

	out := web.withdrawIdentification(id, "bangumi", http.StatusOK)

	got := out.Identification
	if out.Withdrawn.Source != "bangumi" || out.Withdrawn.EntryID != "1" || out.RetractionID == "" || out.OperationID != "" {
		t.Fatalf("withdrawal %+v", out)
	}
	if got.Status != "unprocessed" || len(got.Conclusions) != 0 || len(got.Excluded) != 1 || got.Excluded[0].EntryID != "1" {
		t.Fatalf("identification after the withdrawal %+v", got)
	}
	// What the withdrawn entry brought and nobody touched goes back to before it: the placeholder
	// title under its lock, and no summary, rating or link.
	series := web.series(id)
	if textOf(series.Title) != "Title 1" || textOf(series.LockedFields) != "title" || series.Summary != nil || series.Rating != nil {
		t.Fatalf("series after the withdrawal %+v", series)
	}
	if links := web.seriesLinks(id); len(links) != 0 {
		t.Fatalf("links after the withdrawal %v", links)
	}
	if r := web.ownerReceipt(out.RetractionID); r.Outcome != "changed" || !r.changed("title") || !r.changed("summary") || !r.changed("source_links") {
		t.Fatalf("retraction receipt %+v", r)
	}

	// The agents take the series up again, without the withdrawn entry.
	batch := agent.claim(map[string]any{})
	if !reflect.DeepEqual(batch.ids(), []int64{id}) {
		t.Fatalf("claim after the withdrawal %v", batch.ids())
	}
	again := agent.submit("again", batch.LeaseID, identifyVerdict(id, "the titles match", "bangumi:1"))
	wantResult(t, again[0], id, false, "excluded_candidate")
	again = agent.submit("again-2", batch.LeaseID, identifyVerdict(id, "the titles match", "bangumi:7"))
	wantResult(t, again[0], id, true, "identified")
	if series := web.series(id); textOf(series.Title) != "怪物" || textOf(series.Summary) != "Right summary" {
		t.Fatalf("series identified again %+v", series)
	}

	web.withdrawIdentification(id, "anilist", http.StatusNotFound)
	web.withdrawIdentification(999999, "bangumi", http.StatusNotFound)
}

func TestOwnerWithdrawingOneSourceSupplementsFromTheOthersAgain(t *testing.T) {
	store, cfg := fixture(t)
	unpaced(t, cfg)
	library := newPrefetchLibrary(t, store, "Withdraw one")
	id := library.series("Title 1", "", "01.cbz")
	setSeries(t, store, id, func(p *database.UpdateSeriesMetadataParams) {
		p.Title, p.LockedFields = sqlText("Title 1"), sqlText("title")
	})
	sources := &recordingSources{answer: catalogue(map[string]map[string]*metadata.SeriesMetadata{
		"bangumi": {"Title 1": {Title: "错的作品", Summary: "Wrong summary", SiteRating: &metadata.SiteRating{Value: 6, Scale: 10}, SourceID: 1, SourceURL: "https://bgm.tv/subject/1"}},
		"anilist": {"Title 1": {Title: "Monster", Summary: "AniList summary", SiteRating: &metadata.SiteRating{Value: 80, Scale: 100}, SourceID: 5, SourceURL: "https://anilist.co/manga/5"}},
	})}
	web := openClaimWeb(t, store, cfg, sources, &handClock{now: time.Date(2026, 3, 1, 9, 0, 0, 0, time.UTC)})
	if _, run := web.prefetch("{}"); run.Status != task.StatusCompleted {
		t.Fatalf("prefetch run %+v", run)
	}
	agent := web.mainLoopAgent(cfg, 1, []int64{library.lib.ID}, []string{delegated.Read, delegated.MetadataWrite})
	agent.identifyAll("identify", map[int64][]string{id: {"bangumi:1", "anilist:5"}})
	if series := web.series(id); textOf(series.Title) != "错的作品" || numberOf(series.Rating) != 7 {
		t.Fatalf("series identified with both sources %+v", series)
	}

	out := web.withdrawIdentification(id, "bangumi", http.StatusOK)

	got := out.Identification
	if got.Status != "identified" || len(got.Conclusions) != 1 || got.Conclusions[0].Source != "anilist" || out.RetractionID == "" || out.OperationID == "" {
		t.Fatalf("withdrawing one of two sources %+v", out)
	}
	// The fields the withdrawn entry took part in come back from the source that remains.
	series := web.series(id)
	if textOf(series.Title) != "Monster" || textOf(series.LockedFields) != "title" || textOf(series.Summary) != "AniList summary" || numberOf(series.Rating) != 8 {
		t.Fatalf("series after withdrawing Bangumi %+v", series)
	}
	if links := web.seriesLinks(id); !reflect.DeepEqual(links, map[string]string{"AniList": "https://anilist.co/manga/5"}) {
		t.Fatalf("links after withdrawing Bangumi %v", links)
	}
}

// operationIDs lists the receipt IDs of one series as an agent's operation tools page them.
func (a *mainLoopAgent) operationIDs(series int64) []string {
	a.t.Helper()
	var page struct {
		Operations []struct {
			ID string `json:"id"`
		} `json:"operations"`
	}
	if result := a.call("library_list_metadata_operations", map[string]any{"series_id": series, "limit": 50}, &page); result.IsError {
		a.t.Fatalf("operations of series %d refused: %s", series, resultText(result))
	}
	ids := []string{}
	for _, op := range page.Operations {
		ids = append(ids, op.ID)
	}
	return ids
}

func TestAgentMayNotUndoTheOwnersReceipts(t *testing.T) {
	store, cfg := fixture(t)
	unpaced(t, cfg)
	library := newPrefetchLibrary(t, store, "Receipts")
	owned := library.series("Owned", "", "01.cbz")
	setSeries(t, store, owned, func(p *database.UpdateSeriesMetadataParams) {
		p.Title, p.LockedFields = sqlText("Owned"), sqlText("title")
	})
	agentMade := library.series("Title 2", "", "01.cbz")
	sources := &recordingSources{answer: catalogue(map[string]map[string]*metadata.SeriesMetadata{
		"bangumi": {
			"Monster": {Title: "怪物", Summary: "Owner's pick", SourceID: 7, SourceURL: "https://bgm.tv/subject/7"},
			"Title 2": {Title: "第二部", Summary: "Agent's pick", SourceID: 2, SourceURL: "https://bgm.tv/subject/2"},
		},
	})}
	web := openClaimWeb(t, store, cfg, sources, &handClock{now: time.Date(2026, 3, 1, 9, 0, 0, 0, time.UTC)})
	pick := web.pickEntry(owned, "bangumi", web.manualSearch(owned, "bangumi", "Monster")[0], http.StatusOK)
	if _, run := web.prefetch("{}"); run.Status != task.StatusCompleted {
		t.Fatalf("prefetch run %+v", run)
	}
	identifier := web.mainLoopAgent(cfg, 1, []int64{library.lib.ID}, []string{delegated.Read, delegated.MetadataWrite})
	identified := identifier.identifyAll("identify", map[int64][]string{agentMade: {"bangumi:2"}})
	other := web.mainLoopAgent(cfg, 1, []int64{library.lib.ID}, []string{delegated.Read, delegated.MetadataWrite})

	// The owner's receipt is listed to an agent, but undoing it is refused with the report to use.
	if ids := other.operationIDs(owned); !slices.Contains(ids, pick.OperationID) {
		t.Fatalf("operations of the owner's series %v miss %s", ids, pick.OperationID)
	}
	before := web.series(owned)
	refused, err := other.session.CallTool(t.Context(), &mcp.CallToolParams{Name: "library_undo_metadata_operation",
		Arguments: map[string]any{"request_key": "undo-owner", "operation_id": pick.OperationID}})
	if err != nil || !refused.IsError || !strings.Contains(resultText(refused), "library_report_series") {
		t.Fatalf("undo of the owner's receipt %+v %v", refused, err)
	}
	if after := web.series(owned); !reflect.DeepEqual(after, before) || textOf(after.Title) != "怪物" {
		t.Fatalf("a refused undo changed the series %+v, was %+v", after, before)
	}
	if ids := other.operationIDs(owned); len(ids) != 1 {
		t.Fatalf("a refused undo left a receipt: %v", ids)
	}
	if got := web.ownerReceipt(pick.OperationID); got.Outcome != "changed" {
		t.Fatalf("owner receipt after the refused undo %+v", got)
	}

	// Another credential's receipt stays within the ordinary undo rules.
	var undone undoReceipt
	result := other.call("library_undo_metadata_operation", map[string]any{"request_key": "undo-agent", "operation_id": identified[agentMade].OperationID}, &undone)
	if result.IsError || undone.Outcome != "changed" {
		t.Fatalf("undo of another credential's receipt %+v %s", undone, resultText(result))
	}
	if got := web.series(agentMade); got.Summary != nil {
		t.Fatalf("series after undoing the agent's receipt %+v", got)
	}
}

func TestAgentMayNotUndoTheSupplementOfAnIdentificationTheOwnerConfirmed(t *testing.T) {
	web, agent, _, _, ids := questionedLibrary(t, 3)
	batch := agent.claim(map[string]any{})
	operations := map[int64]string{}
	for i, r := range agent.submit("identify", batch.LeaseID,
		identifyVerdict(ids[0], "the Bangumi title equals the directory", "bangumi:1"),
		identifyVerdict(ids[1], "the Bangumi title equals the directory", "bangumi:2"),
		identifyVerdict(ids[2], "the Bangumi title equals the directory", "bangumi:3")) {
		wantResult(t, r, ids[i], true, "identified")
		operations[r.SeriesID] = r.OperationID
	}
	// The owner makes two of the agent's identifications the owner's: one by finding a disputed
	// identification right, one by picking the same entry in a manual search.
	if _, result := agent.report(ids[0], "disputed_identification", "the cover shows another work"); result.IsError {
		t.Fatalf("dispute refused: %s", resultText(result))
	}
	var kept fullIdentification
	web.decide(seriesPath(ids[0], "keep-identification"), ``, http.StatusOK, &kept)
	if kept.Conclusions[0].Confirmer.Kind != "owner" {
		t.Fatalf("kept identification %+v", kept)
	}
	if pick := web.pickEntry(ids[1], "bangumi", web.manualSearch(ids[1], "bangumi", "Title 2")[0], http.StatusOK); pick.Identification.Conclusions[0].Confirmer.Kind != "owner" {
		t.Fatalf("owner's pick of the identified entry %+v", pick)
	}

	// What those identifications supplemented is the owner's now: no agent undoes it, and the
	// refusal names the report instead.
	for _, id := range ids[:2] {
		before := web.series(id)
		refused, err := agent.session.CallTool(t.Context(), &mcp.CallToolParams{Name: "library_undo_metadata_operation",
			Arguments: map[string]any{"request_key": fmt.Sprintf("undo-%d", id), "operation_id": operations[id]}})
		if err != nil || !refused.IsError || !strings.Contains(resultText(refused), "library_report_series") {
			t.Fatalf("undo of the supplement of series %d the owner confirmed %+v %v", id, refused, err)
		}
		if after := web.series(id); !reflect.DeepEqual(after, before) {
			t.Fatalf("a refused undo changed series %d: %+v, was %+v", id, after, before)
		}
	}
	// An identification still the agent's keeps its supplement undoable.
	var undone undoReceipt
	if result := agent.call("library_undo_metadata_operation", map[string]any{"request_key": "undo-agent", "operation_id": operations[ids[2]]}, &undone); result.IsError || undone.Outcome != "changed" {
		t.Fatalf("undo of the agent's own supplement %+v %s", undone, resultText(result))
	}
}
