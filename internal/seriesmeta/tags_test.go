package seriesmeta

import (
	"slices"
	"testing"

	"yomifolio/internal/metadata"
)

func TestIdentifiedTags(t *testing.T) {
	src := func(name string, tags []string, votes ...metadata.TagVote) metadata.FieldEvidence {
		return metadata.FieldEvidence{Source: name, Metadata: metadata.SourceFacts{Tags: tags, TagVotes: votes}}
	}
	policy := TagPolicy{MinVotes: 10, Blocklist: []string{"Manga", "/^[0-9]{4}年?$/", "/[/"}, MaxAdded: 5}
	for _, tc := range []struct {
		name     string
		existing []string
		sources  []metadata.FieldEvidence
		want     []string
		used     []string
	}{
		// Bangumi metadata stored before votes were kept carries tags only: they skip the threshold
		// like any source without votes, and still meet the blocklist.
		{"legacy bangumi without votes", nil, []metadata.FieldEvidence{src("bangumi", []string{"冷门", "2010年", "manga"})}, []string{"冷门"}, []string{"bangumi"}},
		// A source that reports votes treats a tag it reported without a count as zero votes.
		{"unvoted tag of a voting source", nil, []metadata.FieldEvidence{src("bangumi", []string{"动作", "冷门"}, metadata.TagVote{Name: "动作", Count: 12})}, []string{"动作"}, []string{"bangumi"}},
		// Union before filtering: a tag one source voted below the threshold stays out even when a
		// source without votes repeats it.
		{"union keeps the reported votes", nil, []metadata.FieldEvidence{src("bangumi", []string{"冷门"}, metadata.TagVote{Name: "冷门", Count: 3}), src("anilist", []string{"冷门", "Drama"})}, []string{"Drama"}, []string{"anilist"}},
		{"existing tags ignore case and contribute nothing", []string{"action"}, []metadata.FieldEvidence{src("anilist", []string{"Action"}), src("mal", []string{"Drama"})}, []string{"Drama"}, []string{"mal"}},
		{"cap counts only appended tags", []string{"x"}, []metadata.FieldEvidence{src("anilist", []string{"a", "b", "c", "d", "e", "f"})}, []string{"a", "b", "c", "d", "e"}, []string{"anilist"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, used := IdentifiedTags(tc.existing, tc.sources, policy)
			var names []string
			for _, u := range used {
				names = append(names, u.Source)
			}
			if !slices.Equal(got, tc.want) || !slices.Equal(names, tc.used) {
				t.Fatalf("got %v from %v, want %v from %v", got, names, tc.want, tc.used)
			}
		})
	}
}
