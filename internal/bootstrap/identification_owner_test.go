package bootstrap_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"yomifolio/internal/api"
	"yomifolio/internal/bootstrap"
	"yomifolio/internal/database"
	"yomifolio/internal/metadata"
)

type ownerIdentificationView struct {
	Status          string `json:"status"`
	Identifications []struct {
		Source    string `json:"source"`
		EntryID   string `json:"entry_id"`
		Confirmer string `json:"confirmer"`
	} `json:"identifications"`
	ExcludedCandidates []struct {
		Source  string `json:"source"`
		EntryID string `json:"entry_id"`
		Origin  string `json:"origin"`
	} `json:"excluded_candidates"`
}

// Picking an entry in the single-series manual search records a human identification and
// supplements the series instead of queueing a proposal; picking another entry of the same source
// replaces it: the old entry becomes an excluded candidate, the fields it brought and nobody
// changed since are withdrawn, and the new entry supplements. The library browse filters by the
// derived identification status together with the existing conditions.
func TestOwnerIdentifiesFromManualSearchAndFiltersLibrary(t *testing.T) {
	ctx := t.Context()
	store, cfg := fixture(t)
	root := t.TempDir()
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Comics", Path: root, ScanMode: "none", ScanFormats: "cbz"})
	if err != nil {
		t.Fatal(err)
	}
	ids := map[string]int64{}
	for _, name := range []string{"Alpha", "Bravo", "Charlie"} {
		s, e := store.CreateSeries(ctx, database.CreateSeriesParams{LibraryID: lib.ID, Name: name, Path: filepath.Join(root, name)})
		if e != nil {
			t.Fatal(e)
		}
		ids[name] = s.ID
		if _, e = store.DB().ExecContext(ctx, `UPDATE series SET title=name, locked_fields='title', status='ongoing' WHERE id=?`, s.ID); e != nil {
			t.Fatal(e)
		}
	}
	entries := []*metadata.SeriesMetadata{
		{Title: "Alpha 甲", Summary: "first summary", Publisher: "First Pub", SourceID: 101, SourceURL: "https://bgm.tv/subject/101"},
		{Title: "Alpha 乙", Summary: "second summary", Publisher: "Second Pub", SourceID: 102, SourceURL: "https://bgm.tv/subject/102"},
	}
	sources := &recordingSources{queries: map[string][]string{}, search: func(_ context.Context, source, _ string) ([]*metadata.SeriesMetadata, int, error) {
		if source != "bangumi" {
			return nil, 0, errors.New("source down")
		}
		return entries, len(entries), nil
	}}
	process, err := bootstrap.Open(ctx, store, cfg, bootstrap.Options{Sources: api.ExternalSources{Metadata: sources.provider, Unthrottled: true}, Now: (&testClock{now: time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)}).Now})
	if err != nil {
		t.Fatal(err)
	}
	defer process.Close()
	request := sourceHTTP(t, process)
	alpha := ids["Alpha"]

	var found struct {
		Results []json.RawMessage `json:"results"`
	}
	if err = json.Unmarshal(request("GET", fmt.Sprintf("/series/%d/scrape-search?provider=bangumi", alpha), "", 200).Body.Bytes(), &found); err != nil || len(found.Results) != 2 {
		t.Fatalf("search %s %v", found.Results, err)
	}
	identification := func() ownerIdentificationView {
		t.Helper()
		var v ownerIdentificationView
		if e := json.Unmarshal(request("GET", fmt.Sprintf("/series/%d/identification", alpha), "", 200).Body.Bytes(), &v); e != nil {
			t.Fatal(e)
		}
		return v
	}
	read := func() seriesContextView {
		t.Helper()
		var v seriesContextView
		if e := json.Unmarshal(request("GET", fmt.Sprintf("/series/%d/context", alpha), "", 200).Body.Bytes(), &v); e != nil {
			t.Fatal(e)
		}
		return v
	}
	proposals := func() int {
		t.Helper()
		var n int
		if e := store.DB().QueryRowContext(ctx, `SELECT count(*) FROM metadata_reviews WHERE series_id=?`, alpha).Scan(&n); e != nil {
			t.Fatal(e)
		}
		return n
	}

	request("POST", fmt.Sprintf("/series/%d/scrape-apply?provider=bangumi", alpha), string(found.Results[0]), 200)
	v := identification()
	if v.Status != "identified" || len(v.Identifications) != 1 || v.Identifications[0].Source != "bangumi" || v.Identifications[0].EntryID != "101" || v.Identifications[0].Confirmer != "human" {
		t.Fatalf("picked entry is not a human identification: %+v", v)
	}
	if c := read(); c.Series.Title.String != "Alpha 甲" || c.Series.Summary.String != "first summary" || c.Series.Publisher.String != "First Pub" {
		t.Fatalf("pick did not supplement: %+v", c.Series)
	}
	if n := proposals(); n != 0 {
		t.Fatalf("pick queued %d proposals", n)
	}

	// The owner corrects the publisher by hand; replacing must keep that.
	if _, err = store.DB().ExecContext(ctx, `UPDATE series SET publisher='Hand Pub' WHERE id=?`, alpha); err != nil {
		t.Fatal(err)
	}
	request("POST", fmt.Sprintf("/series/%d/scrape-apply?provider=bangumi", alpha), string(found.Results[1]), 200)
	v = identification()
	if len(v.Identifications) != 1 || v.Identifications[0].EntryID != "102" || v.Identifications[0].Confirmer != "human" {
		t.Fatalf("replacement not recorded: %+v", v)
	}
	if len(v.ExcludedCandidates) != 1 || v.ExcludedCandidates[0].Source != "bangumi" || v.ExcludedCandidates[0].EntryID != "101" {
		t.Fatalf("replaced entry not excluded: %+v", v.ExcludedCandidates)
	}
	if c := read(); c.Series.Title.String != "Alpha 乙" || c.Series.Summary.String != "second summary" || c.Series.Publisher.String != "Hand Pub" {
		t.Fatalf("replacement did not withdraw and resupplement: %+v", c.Series)
	}
	if n := proposals(); n != 0 {
		t.Fatalf("replacement queued %d proposals", n)
	}

	// Picking the identified entry again changes nothing.
	request("POST", fmt.Sprintf("/series/%d/scrape-apply?provider=bangumi", alpha), string(found.Results[1]), 200)
	if again := identification(); len(again.Identifications) != 1 || again.Identifications[0].EntryID != "102" || len(again.ExcludedCandidates) != 1 {
		t.Fatalf("repick changed the identification: %+v", again)
	}

	request("PUT", fmt.Sprintf("/series/%d/identification/owner-review", ids["Charlie"]), "", 200)
	names := func(query string) []string {
		t.Helper()
		var page struct {
			Items []struct {
				Name string `json:"name"`
			} `json:"items"`
		}
		if e := json.Unmarshal(request("GET", fmt.Sprintf("/series/search?libraryId=%d&%s", lib.ID, query), "", 200).Body.Bytes(), &page); e != nil {
			t.Fatal(e)
		}
		var out []string
		for _, item := range page.Items {
			out = append(out, item.Name)
		}
		slices.Sort(out)
		return out
	}
	for query, want := range map[string][]string{
		"identification=identified":                  {"Alpha"},
		"identification=unprocessed":                 {"Bravo"},
		"identification=owner_reviewed":              {"Charlie"},
		"identification=unprocessed&status=ongoing":  {"Bravo"},
		"identification=unprocessed&status=finished": nil,
		"status=ongoing":                             {"Alpha", "Bravo", "Charlie"},
	} {
		if got := names(query); !slices.Equal(got, want) {
			t.Errorf("%s: %v, want %v", query, got, want)
		}
	}
	request("GET", fmt.Sprintf("/series/search?libraryId=%d&identification=bogus", lib.ID), "", 400)
}
