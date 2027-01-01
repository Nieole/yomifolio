package api

import (
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"yomifolio/internal/catalogsearch"
)

// searchBooks answers one batch of the global search over catalogue entries.
func (c *ReaderHTTP) searchBooks(r *http.Request) (SearchResult, error) {
	params, parseErr := url.ParseQuery(r.URL.RawQuery)
	if parseErr != nil || len(params["cursor"]) > 1 {
		return SearchResult{}, catalogsearch.ErrCursor
	}
	limit := 20
	if values, ok := params["limit"]; ok {
		if len(values) != 1 || values[0] == "" || strings.IndexFunc(values[0], func(r rune) bool { return r < '0' || r > '9' }) >= 0 {
			return SearchResult{}, fmt.Errorf("%w: limit %q", errInvalidQuery, values)
		}
		var err error
		limit, err = strconv.Atoi(values[0])
		if err != nil || limit < 1 || limit > 100 {
			return SearchResult{}, fmt.Errorf("%w: limit %q", errInvalidQuery, values[0])
		}
	}
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return SearchResult{}, err
	}
	// authGate revalidates the current account on every request. All current
	// readers can access all catalogue libraries; role changes invalidate cursors.
	authority := "anonymous"
	if user, ok := userFromContext(r.Context()); ok {
		authority = user.Role
	}
	result, err := c.search.Query(r.Context(), subject, params.Get("q"), params.Get("target"), int32(limit), params.Get("cursor"), authority)
	if err != nil {
		return SearchResult{}, err
	}
	out := SearchResult{Hits: make([]*SearchHit, 0, len(result.Hits)), Total: result.Total, MaxScore: result.MaxScore, HasMore: result.HasMore, NextCursor: result.NextCursor}
	for _, hit := range result.Hits {
		out.Hits = append(out.Hits, &SearchHit{ID: hit.ID, Score: hit.Score, Fields: SearchHitFields{LibraryID: hit.LibraryID, ID: hit.ID, Title: hit.Title, SeriesName: hit.SeriesName, Type: hit.Kind, CoverPath: hit.CoverPath}})
	}
	return out, nil
}
