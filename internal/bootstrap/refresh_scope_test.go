// These tests guard the refresh scopes the assembled process announces on /api/events for the use
// cases whose publication bootstrap wires: an open series page refreshes when that series' metadata
// changes, and AI grouping refreshes the collection pages it created, and the review pages only when
// the review queue changed, without touching the others.

package bootstrap_test

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/api"
	"yomifolio/internal/bootstrap"
	"yomifolio/internal/config"
	"yomifolio/internal/database"
	"yomifolio/internal/metadata"
)

// refreshStream is the administrator's /api/events connection, reduced to its refresh frames.
type refreshStream struct {
	t      *testing.T
	web    *identificationWeb
	frames <-chan string
	probe  database.Library
}

// openRefreshStream subscribes the administrator of web. Saving probe announces a refresh of that
// library alone, which tells the stream is registered and, later, that nothing else came before it.
func openRefreshStream(t *testing.T, web *identificationWeb, probe database.Library) *refreshStream {
	t.Helper()
	server := httptest.NewServer(web.router)
	t.Cleanup(server.Close)
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, server.URL+"/api/events", nil)
	if err != nil {
		t.Fatal(err)
	}
	req.AddCookie(web.cookie)
	resp, err := server.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = resp.Body.Close() })
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("events %d", resp.StatusCode)
	}
	frames := make(chan string, 256)
	go func() {
		defer close(frames)
		lines := bufio.NewScanner(resp.Body)
		for lines.Scan() {
			if frame, ok := strings.CutPrefix(lines.Text(), "data: refresh:"); ok {
				select {
				case frames <- frame:
				case <-ctx.Done():
					return
				}
			}
		}
	}()
	s := &refreshStream{t: t, web: web, frames: frames, probe: probe}
	// The broker registers a stream only after answering it: probe until one probe arrives.
	for registered := false; !registered; {
		s.saveProbe()
		select {
		case frame := <-frames:
			registered = s.isProbe(frame)
		case <-time.After(100 * time.Millisecond):
		}
	}
	return s
}

func (s *refreshStream) saveProbe() {
	s.t.Helper()
	body, _ := json.Marshal(map[string]any{"name": s.probe.Name, "path": s.probe.Path, "scan_mode": "none", "scan_formats": "cbz"})
	if rec := s.web.raw("PUT", fmt.Sprintf("/api/libraries/%d", s.probe.ID), string(body)); rec.Code != http.StatusOK {
		s.t.Fatalf("probe save %d %s", rec.Code, rec.Body)
	}
}

func (s *refreshStream) isProbe(frame string) bool {
	var scope struct {
		LibraryID int64 `json:"library_id"`
		SeriesID  int64 `json:"series_id"`
	}
	return json.Unmarshal([]byte(frame), &scope) == nil && scope.LibraryID == s.probe.ID && scope.SeriesID == 0
}

// next returns the scope of the first refresh that is not a probe's.
func (s *refreshStream) next() map[string]any {
	s.t.Helper()
	deadline := time.After(30 * time.Second)
	for {
		select {
		case frame, open := <-s.frames:
			if !open {
				s.t.Fatal("event stream closed")
			}
			if s.isProbe(frame) {
				continue
			}
			scope := map[string]any{}
			if err := json.Unmarshal([]byte(frame), &scope); err != nil {
				s.t.Fatalf("refresh frame %q: %v", frame, err)
			}
			return scope
		case <-deadline:
			s.t.Fatal("no refresh arrived")
		}
	}
}

// expect requires the next refresh to have exactly the scope want.
func (s *refreshStream) expect(want map[string]any) {
	s.t.Helper()
	if got := s.next(); !reflect.DeepEqual(got, want) {
		s.t.Fatalf("refresh scope %v, want %v", got, want)
	}
}

// quiet requires that nothing was announced since the last refresh read. Frames arrive in the order
// they were published, so a fresh probe arriving next proves no other refresh came before it.
func (s *refreshStream) quiet() {
	s.t.Helper()
	s.saveProbe()
	select {
	case frame, open := <-s.frames:
		if !open {
			s.t.Fatal("event stream closed")
		}
		if !s.isProbe(frame) {
			s.t.Fatalf("unexpected refresh %s", frame)
		}
	case <-time.After(30 * time.Second):
		s.t.Fatal("the probe never arrived")
	}
}

// TestOwnerIdentificationAndItsUndoRefreshTheIdentifiedSeries: the owner's pick refreshes the series and
// the review queues; undoing the supplement it brought changes the series alone.
func TestOwnerIdentificationAndItsUndoRefreshTheIdentifiedSeries(t *testing.T) {
	store, cfg := fixture(t)
	unpaced(t, cfg)
	library := newPrefetchLibrary(t, store, "Manual")
	id := library.series("Title 1", "", "01.cbz")
	probe := newPrefetchLibrary(t, store, "Probe").lib
	sources := &recordingSources{answer: catalogue(map[string]map[string]*metadata.SeriesMetadata{
		"bangumi": {"Monster": {Title: "怪物", Summary: "Source summary", SourceID: 7, SourceURL: "https://bgm.tv/subject/7"}},
	})}
	web := openClaimWeb(t, store, cfg, sources, &handClock{now: time.Date(2026, 3, 1, 9, 0, 0, 0, time.UTC)})
	stream := openRefreshStream(t, web, probe)
	series := map[string]any{"series_id": float64(id), "library_id": float64(library.lib.ID)}
	// An identification settles what the review queues hold: it supersedes the series' pending proposals.
	identified := map[string]any{"series_id": float64(id), "library_id": float64(library.lib.ID), "areas": []any{"catalog", "reviews"}}

	results := web.manualSearch(id, "bangumi", "Monster")
	if len(results) != 1 {
		t.Fatalf("manual search results %s", results)
	}
	pick := web.pickEntry(id, "bangumi", results[0], http.StatusOK)
	if pick.OperationID == "" {
		t.Fatalf("the pick supplemented nothing %+v", pick)
	}
	stream.expect(identified)

	if rec := web.raw("POST", "/api/mcp/operations/"+pick.OperationID+"/undo", `{"request_key":"owner-undo"}`); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"outcome":"changed"`) {
		t.Fatalf("owner undo %d %s", rec.Code, rec.Body)
	}
	stream.expect(series)
}

func TestAIGroupingRefreshesTheReviewsThenTheCollections(t *testing.T) {
	store, cfg := fixture(t)
	library := newPrefetchLibrary(t, store, "Grouped")
	first, second := library.series("One", ""), library.series("Two", "")
	probe := newPrefetchLibrary(t, store, "Probe").lib
	ai := &controlledAI{controlledSource: &controlledSource{}, grouping: func(context.Context, []metadata.CandidateSeries) ([]metadata.AIGroupCollection, error) {
		return []metadata.AIGroupCollection{{Name: "Suggested shelf", SeriesIDs: []int64{first, second}}}, nil
	}}
	process, err := bootstrap.Open(context.Background(), store, cfg, bootstrap.Options{Sources: api.ExternalSources{AI: func(_, _, _, _, _, _ string, _ int) metadata.AIProvider { return ai }}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(process.Close)
	router := chi.NewRouter()
	process.HTTP.SetupRoutes(router)
	web := &identificationWeb{t: t, store: store, process: process, router: router}
	web.setupAdmin()
	stream := openRefreshStream(t, web, probe)

	if rec := web.raw("POST", fmt.Sprintf("/api/libraries/%d/ai-grouping", library.lib.ID), "{}"); rec.Code != http.StatusAccepted {
		t.Fatalf("generate %d %s", rec.Code, rec.Body)
	}
	stream.expect(map[string]any{"library_id": float64(library.lib.ID), "areas": []any{"reviews"}})

	var review int64
	if err := store.DB().QueryRow(`SELECT id FROM ai_grouping_reviews WHERE library_id = ?`, library.lib.ID).Scan(&review); err != nil {
		t.Fatal(err)
	}
	if rec := web.raw("POST", fmt.Sprintf("/api/ai-grouping/reviews/%d/apply", review), ""); rec.Code != http.StatusOK {
		t.Fatalf("apply %d %s", rec.Code, rec.Body)
	}
	stream.expect(map[string]any{"areas": []any{"collections", "reviews"}})
}

// groupingCandidate is one candidate collection a queued AI grouping review proposes.
type groupingCandidate struct {
	name   string
	series []int64
}

// queueGrouping queues a pending AI grouping review of library proposing candidates, and answers the
// review and its candidates in order.
func queueGrouping(t *testing.T, store database.Store, library int64, candidates ...groupingCandidate) (int64, []int64) {
	t.Helper()
	ctx := context.Background()
	review, err := store.CreateAIGroupingReview(ctx, database.CreateAIGroupingReviewParams{LibraryID: library, Provider: "controlled", Status: "pending", CollectionCount: int64(len(candidates))})
	if err != nil {
		t.Fatal(err)
	}
	ids := make([]int64, 0, len(candidates))
	for _, candidate := range candidates {
		members, _ := json.Marshal(candidate.series)
		row, err := store.CreateAIGroupingReviewCollection(ctx, database.CreateAIGroupingReviewCollectionParams{ReviewID: review.ID, Name: candidate.name, SeriesIds: string(members), SeriesCount: int64(len(candidate.series)), Status: "pending"})
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, row.ID)
	}
	return review.ID, ids
}

// openGroupingStream opens the assembled process over store for its administrator and subscribes
// them to its refreshes.
func openGroupingStream(t *testing.T, store database.Store, cfg *config.Manager) (*identificationWeb, *refreshStream) {
	t.Helper()
	probe := newPrefetchLibrary(t, store, "Probe").lib
	web := openIdentificationWeb(t, store, cfg)
	t.Cleanup(web.process.Close)
	web.setupAdmin()
	return web, openRefreshStream(t, web, probe)
}

// TestApplyingOneCandidateRefreshesTheReviewsOnlyWhenItSettlesTheReview: applying one candidate
// refreshes the collection pages; the review pages only when it leaves no candidate pending and the
// review drops out of the queue, so working through a review keeps its reader's place in the queue.
func TestApplyingOneCandidateRefreshesTheReviewsOnlyWhenItSettlesTheReview(t *testing.T) {
	for _, tc := range []struct {
		name       string
		candidates []string
		want       []any
	}{
		{name: "another candidate stays pending", candidates: []string{"Applied shelf", "Pending shelf"}, want: []any{"collections"}},
		{name: "the last candidate settles the review", candidates: []string{"Applied shelf"}, want: []any{"collections", "reviews"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			store, cfg := fixture(t)
			library := newPrefetchLibrary(t, store, "Grouped")
			series := []int64{library.series("One", ""), library.series("Two", "")}
			candidates := make([]groupingCandidate, 0, len(tc.candidates))
			for _, name := range tc.candidates {
				candidates = append(candidates, groupingCandidate{name: name, series: series})
			}
			review, ids := queueGrouping(t, store, library.lib.ID, candidates...)
			web, stream := openGroupingStream(t, store, cfg)

			if rec := web.raw("POST", fmt.Sprintf("/api/ai-grouping/reviews/%d/collections/%d/apply", review, ids[0]), ""); rec.Code != http.StatusOK {
				t.Fatalf("apply %d %s", rec.Code, rec.Body)
			}
			stream.expect(map[string]any{"areas": tc.want})
			stream.quiet()
		})
	}
}

// TestApplyingTheWholeReviewRefreshesTheReviewsThoughACandidateStaysPending: a candidate whose series
// are gone is skipped and stays pending, and applying the whole review still refreshes the review pages.
func TestApplyingTheWholeReviewRefreshesTheReviewsThoughACandidateStaysPending(t *testing.T) {
	store, cfg := fixture(t)
	library := newPrefetchLibrary(t, store, "Grouped")
	alive, gone := library.series("Alive", ""), library.series("Gone", "")
	review, _ := queueGrouping(t, store, library.lib.ID, groupingCandidate{name: "Alive shelf", series: []int64{alive}}, groupingCandidate{name: "Gone shelf", series: []int64{gone}})
	if _, err := store.DB().Exec(`DELETE FROM series WHERE id = ?`, gone); err != nil {
		t.Fatal(err)
	}
	web, stream := openGroupingStream(t, store, cfg)

	rec := web.raw("POST", fmt.Sprintf("/api/ai-grouping/reviews/%d/apply", review), "")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"skipped":1`) {
		t.Fatalf("apply %d %s", rec.Code, rec.Body)
	}
	stream.expect(map[string]any{"areas": []any{"collections", "reviews"}})
	stream.quiet()
}

// TestRejectingRefreshesTheReviewsOnlyWhenItSettlesTheReview: a rejection creates no collection, so it
// announces nothing while the review stays pending; once no candidate is left pending the review
// drops out of the queue, and the review pages of its library refresh.
func TestRejectingRefreshesTheReviewsOnlyWhenItSettlesTheReview(t *testing.T) {
	for _, tc := range []struct {
		name       string
		candidates []string
		whole      bool
		settles    bool
	}{
		{name: "another candidate stays pending", candidates: []string{"Rejected shelf", "Pending shelf"}},
		{name: "the last candidate settles the review", candidates: []string{"Rejected shelf"}, settles: true},
		{name: "rejecting the whole review settles it", candidates: []string{"Rejected shelf", "Pending shelf"}, whole: true, settles: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			store, cfg := fixture(t)
			library := newPrefetchLibrary(t, store, "Grouped")
			series := []int64{library.series("One", ""), library.series("Two", "")}
			candidates := make([]groupingCandidate, 0, len(tc.candidates))
			for _, name := range tc.candidates {
				candidates = append(candidates, groupingCandidate{name: name, series: series})
			}
			review, ids := queueGrouping(t, store, library.lib.ID, candidates...)
			web, stream := openGroupingStream(t, store, cfg)

			path := fmt.Sprintf("/api/ai-grouping/reviews/%d/collections/%d/reject", review, ids[0])
			if tc.whole {
				path = fmt.Sprintf("/api/ai-grouping/reviews/%d/reject", review)
			}
			if rec := web.raw("POST", path, ""); rec.Code != http.StatusOK {
				t.Fatalf("reject %d %s", rec.Code, rec.Body)
			}
			if tc.settles {
				stream.expect(map[string]any{"library_id": float64(library.lib.ID), "areas": []any{"reviews"}})
			}
			stream.quiet()
		})
	}
}
