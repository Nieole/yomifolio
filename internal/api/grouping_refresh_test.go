package api

import (
	"reflect"
	"testing"

	"yomifolio/internal/application"
	"yomifolio/internal/organize"
)

func TestGroupingRefreshNamesWhatADecisionChanged(t *testing.T) {
	collections := []application.RefreshArea{application.RefreshCollections}
	collectionsAndReviews := []application.RefreshArea{application.RefreshCollections, application.RefreshReviews}
	reviews := []application.RefreshArea{application.RefreshReviews}
	cases := []struct {
		name     string
		decided  organize.AIGroupingDecided
		want     application.Refresh
		announce bool
	}{
		{"one candidate applied, review stays pending", organize.AIGroupingDecided{Applied: true, LibraryID: 3}, application.Refresh{Areas: collections}, true},
		{"last candidate applied settles the review", organize.AIGroupingDecided{Applied: true, Settled: true, LibraryID: 3}, application.Refresh{Areas: collectionsAndReviews}, true},
		{"whole review applied", organize.AIGroupingDecided{Applied: true, Whole: true, LibraryID: 3}, application.Refresh{Areas: collectionsAndReviews}, true},
		{"rejection that settles the review", organize.AIGroupingDecided{Settled: true, LibraryID: 3}, application.Refresh{LibraryID: 3, Areas: reviews}, true},
		{"rejection of one candidate, review stays pending", organize.AIGroupingDecided{LibraryID: 3}, application.Refresh{LibraryID: 3, Areas: reviews}, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, announce := GroupingRefresh(tc.decided)
			if announce != tc.announce {
				t.Fatalf("announce = %v, want %v", announce, tc.announce)
			}
			if announce && !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("refresh = %+v, want %+v", got, tc.want)
			}
		})
	}
}
