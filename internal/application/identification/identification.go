// Package identification owns series identification: durable conclusions per series and source,
// excluded candidates, reports and owner decisions, and the identification status derived from them.
// Status is never stored; every reader derives it from those facts with statusSQL.
package identification

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"sync"
	"time"

	"yomifolio/internal/application/delegated"
	"yomifolio/internal/application/enrichment"
	"yomifolio/internal/metadata"
)

// ErrNotFound reports a series that does not exist.
var ErrNotFound = errors.New("series not found")

// Status is a derived identification status.
type Status string

const (
	Unprocessed   Status = "unprocessed"
	Identified    Status = "identified"
	NeedsHuman    Status = "needs_human"
	NeedsRecheck  Status = "needs_recheck"
	NotFound      Status = "not_found"
	OwnerReviewed Status = "owner_reviewed"
)

// Confirmer kinds of an identification conclusion.
const (
	ConfirmedByHuman = "human"
	ConfirmedByAgent = "agent"
)

// Conclusion is one source's identification of a series. An agent conclusion names the
// credential and its owning user; a human conclusion names the user when one is known.
type Conclusion struct {
	Source          string    `json:"source"`
	EntryID         string    `json:"entry_id"`
	EntryURL        string    `json:"entry_url"`
	SourceTitle     string    `json:"source_title"`
	OriginalName    string    `json:"original_name"`
	Aliases         []string  `json:"aliases"`
	Confirmer       string    `json:"confirmer"`
	ConfirmerUserID int64     `json:"confirmer_user_id"`
	CredentialID    string    `json:"credential_id"`
	Reason          string    `json:"reason"`
	ConfirmedAt     time.Time `json:"confirmed_at"`
	// Metadata is the source entry's full metadata supplementation reads, when known.
	Metadata *metadata.SeriesMetadata `json:"-"`
}

// ExcludedCandidate is a source entry a human vetoed for the series.
type ExcludedCandidate struct {
	Source    string    `json:"source"`
	EntryID   string    `json:"entry_id"`
	EntryURL  string    `json:"entry_url"`
	Origin    string    `json:"origin"`
	CreatedAt time.Time `json:"created_at"`
}

// SeriesIdentification is the owner-facing view of one series.
type SeriesIdentification struct {
	SeriesID        int64      `json:"series_id"`
	Status          Status     `json:"status"`
	OwnerReviewedAt *time.Time `json:"owner_reviewed_at,omitempty"`
	// NotFoundSources are the sources searched when the series was judged not found.
	NotFoundSources    []string            `json:"not_found_sources,omitempty"`
	Identifications    []Conclusion        `json:"identifications"`
	ExcludedCandidates []ExcludedCandidate `json:"excluded_candidates"`
}

// StatusCounts counts series per identification status.
type StatusCounts struct {
	Unprocessed   int `json:"unprocessed"`
	Identified    int `json:"identified"`
	NeedsHuman    int `json:"needs_human"`
	NeedsRecheck  int `json:"needs_recheck"`
	NotFound      int `json:"not_found"`
	OwnerReviewed int `json:"owner_reviewed"`
}

// Progress is the per-status count over the libraries a credential may read.
type Progress struct {
	LibraryIDs []int64      `json:"library_ids"`
	Counts     StatusCounts `json:"counts"`
	Total      int          `json:"total"`
	// Prefetch splits the unprocessed series by whether their evidence packet is ready.
	Prefetch PrefetchProgress `json:"prefetch"`
}

// ProgressInput narrows progress to some of the credential's libraries.
type ProgressInput struct {
	LibraryIDs []int64 `json:"library_ids,omitempty" jsonschema:"optional subset of the credential's libraries; default all"`
}

// Service is the identification use case module.
type Service struct {
	db        *sql.DB
	delegated *delegated.Service
	now       func() time.Time
	prefetch  *PrefetchAccess
	throttle  *throttle
	// packetMu serializes the read-modify-write of evidence packets (see mergePacket).
	packetMu sync.Mutex
	// coverTransport carries candidate cover fetches; nil is the default network.
	coverTransport http.RoundTripper
	// enrichment supplements a series after its identification is confirmed; nil skips it.
	enrichment *enrichment.Service
	// priority is the configured source priority for supplementation.
	priority func() []string
}

// WithEnrichment supplements series after confirmed identifications, taking text fields by the
// source priority priority returns.
func (s *Service) WithEnrichment(e *enrichment.Service, priority func() []string) *Service {
	s.enrichment, s.priority = e, priority
	return s
}

// New builds the module. now is the module's only clock; nil means the real clock.
func New(db *sql.DB, access *delegated.Service, now func() time.Time) *Service {
	if now == nil {
		now = time.Now
	}
	return &Service{db: db, delegated: access, now: now}
}

// Get reads the identification view of one series for the owner.
func (s *Service) Get(ctx context.Context, seriesID int64) (SeriesIdentification, error) {
	out := SeriesIdentification{SeriesID: seriesID, Identifications: []Conclusion{}, ExcludedCandidates: []ExcludedCandidate{}}
	var reviewed sql.NullTime
	var notFound sql.NullString
	err := s.db.QueryRowContext(ctx, `SELECT `+statusSQL+`, d.owner_reviewed_at, d.not_found_sources FROM series s LEFT JOIN series_identification_decisions d ON d.series_id=s.id WHERE s.id=?`, seriesID).Scan(&out.Status, &reviewed, &notFound)
	if errors.Is(err, sql.ErrNoRows) {
		return out, ErrNotFound
	}
	if err != nil {
		return out, err
	}
	if reviewed.Valid {
		out.OwnerReviewedAt = &reviewed.Time
	}
	if notFound.Valid {
		_ = json.Unmarshal([]byte(notFound.String), &out.NotFoundSources)
	}
	rows, err := s.db.QueryContext(ctx, `SELECT source,entry_id,entry_url,source_title,original_name,aliases,confirmer,confirmer_user_id,credential_id,reason,confirmed_at FROM series_identifications WHERE series_id=? ORDER BY source`, seriesID)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var c Conclusion
		var aliases string
		if err = rows.Scan(&c.Source, &c.EntryID, &c.EntryURL, &c.SourceTitle, &c.OriginalName, &aliases, &c.Confirmer, &c.ConfirmerUserID, &c.CredentialID, &c.Reason, &c.ConfirmedAt); err != nil {
			return out, err
		}
		if json.Unmarshal([]byte(aliases), &c.Aliases) != nil || c.Aliases == nil {
			c.Aliases = []string{}
		}
		out.Identifications = append(out.Identifications, c)
	}
	if err = rows.Err(); err != nil {
		return out, err
	}
	excluded, err := s.db.QueryContext(ctx, `SELECT source,entry_id,entry_url,origin,created_at FROM series_excluded_candidates WHERE series_id=? ORDER BY source,entry_id`, seriesID)
	if err != nil {
		return out, err
	}
	defer excluded.Close()
	for excluded.Next() {
		var c ExcludedCandidate
		if err = excluded.Scan(&c.Source, &c.EntryID, &c.EntryURL, &c.Origin, &c.CreatedAt); err != nil {
			return out, err
		}
		out.ExcludedCandidates = append(out.ExcludedCandidates, c)
	}
	return out, excluded.Err()
}

// SetOwnerReviewed marks or unmarks a series as owner-reviewed and returns the new view.
// Marking an already reviewed series keeps its original time.
func (s *Service) SetOwnerReviewed(ctx context.Context, seriesID int64, reviewed bool) (SeriesIdentification, error) {
	var exists int
	if err := s.db.QueryRowContext(ctx, `SELECT 1 FROM series WHERE id=?`, seriesID).Scan(&exists); errors.Is(err, sql.ErrNoRows) {
		return SeriesIdentification{}, ErrNotFound
	} else if err != nil {
		return SeriesIdentification{}, err
	}
	var err error
	if reviewed {
		_, err = s.db.ExecContext(ctx, `INSERT INTO series_identification_decisions(series_id,owner_reviewed_at) VALUES(?,?)
ON CONFLICT(series_id) DO UPDATE SET owner_reviewed_at=COALESCE(owner_reviewed_at,excluded.owner_reviewed_at)`, seriesID, s.now().UTC())
	} else {
		_, err = s.db.ExecContext(ctx, `UPDATE series_identification_decisions SET owner_reviewed_at=NULL WHERE series_id=?`, seriesID)
	}
	if err != nil {
		return SeriesIdentification{}, err
	}
	return s.Get(ctx, seriesID)
}

// Progress counts series per status over the credential's libraries, or the requested subset,
// each of which must currently grant read.
func (s *Service) Progress(ctx context.Context, subject delegated.Subject, in ProgressInput) (Progress, error) {
	if len(in.LibraryIDs) > 256 {
		return Progress{}, delegated.ErrInvalid
	}
	libraries := slices.Clone(in.LibraryIDs)
	if len(libraries) == 0 {
		authority, err := s.delegated.Credential(ctx, subject)
		if err != nil {
			return Progress{}, err
		}
		libraries = slices.Clone(authority.LibraryIDs)
	}
	slices.Sort(libraries)
	libraries = slices.Compact(libraries)
	out := Progress{LibraryIDs: libraries}
	for _, id := range libraries {
		if id <= 0 {
			return Progress{}, delegated.ErrInvalid
		}
		if err := s.delegated.Authorize(ctx, subject, id, delegated.Read); err != nil {
			return Progress{}, err
		}
		rows, err := s.db.QueryContext(ctx, `SELECT `+statusSQL+` AS identification_status, count(*) FROM series s LEFT JOIN series_identification_decisions d ON d.series_id=s.id WHERE s.library_id=? GROUP BY identification_status`, id)
		if err != nil {
			return Progress{}, err
		}
		for rows.Next() {
			var status Status
			var n int
			if err = rows.Scan(&status, &n); err != nil {
				rows.Close()
				return Progress{}, err
			}
			out.Total += n
			switch status {
			case Unprocessed:
				out.Counts.Unprocessed += n
			case Identified:
				out.Counts.Identified += n
			case NeedsHuman:
				out.Counts.NeedsHuman += n
			case NeedsRecheck:
				out.Counts.NeedsRecheck += n
			case NotFound:
				out.Counts.NotFound += n
			case OwnerReviewed:
				out.Counts.OwnerReviewed += n
			default:
				rows.Close()
				return Progress{}, fmt.Errorf("unknown identification status %q", status)
			}
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return Progress{}, err
		}
		prefetch, err := s.prefetchCounts(ctx, id)
		if err != nil {
			return Progress{}, err
		}
		out.Prefetch.Ready += prefetch.Ready
		out.Prefetch.Pending += prefetch.Pending
	}
	return out, nil
}
