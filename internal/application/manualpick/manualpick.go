// Package manualpick applies the entry the owner picked in a series' manual metadata search: an
// identification source's entry is a human-confirmed identification, anything else, such as an
// LLM result, is queued as a metadata proposal.
package manualpick

import (
	"context"
	"errors"
	"fmt"

	"yomifolio/internal/application/identification"
	"yomifolio/internal/database"
	"yomifolio/internal/metadata"
	"yomifolio/internal/proposal"
)

var (
	// ErrSeriesNotFound reports a pick for a series that does not exist.
	ErrSeriesNotFound = errors.New("series not found")
	// ErrQueue wraps a failure to queue the pick as a proposal.
	ErrQueue = errors.New("queue metadata proposal")
)

// Series reads the picked series.
type Series interface {
	GetSeries(context.Context, int64) (database.Series, error)
}

// Proposals queues a pick that is not an identification.
type Proposals interface {
	Queue(context.Context, database.Series, *metadata.SeriesMetadata, string, string, proposal.QueueOptions) (proposal.QueueResult, error)
}

// Pick is one manual-search pick. SourceURL is the entry link to record when the result names none.
type Pick struct {
	UserID    int64
	SeriesID  int64
	Provider  string
	Result    metadata.SeriesMetadata
	SourceURL string
	// Force queues a proposal even when the same one was rejected before, so a mistaken
	// rejection does not block the same data forever.
	Force bool
}

// Outcome is either the series' identification after the pick or the proposal queue result.
type Outcome struct {
	Identification *identification.SeriesIdentification
	Queued         *proposal.QueueResult
	Series         database.Series
}

// Service applies manual-search picks. A nil identification keeps every pick a proposal.
type Service struct {
	series         Series
	proposals      Proposals
	identification *identification.Service
}

// New builds the use case.
func New(series Series, proposals Proposals, identification *identification.Service) *Service {
	return &Service{series: series, proposals: proposals, identification: identification}
}

// Apply records the pick. Identification errors pass through unchanged.
func (s *Service) Apply(ctx context.Context, pick Pick) (Outcome, error) {
	series, err := s.series.GetSeries(ctx, pick.SeriesID)
	if err != nil {
		return Outcome{}, ErrSeriesNotFound
	}
	if _, ok := identification.SourceKey(pick.Provider); ok && s.identification != nil {
		if pick.Result.SourceURL == "" {
			pick.Result.SourceURL = pick.SourceURL
		}
		view, err := s.identification.ConfirmByOwner(ctx, pick.UserID, pick.SeriesID, pick.Provider, &pick.Result)
		if err != nil {
			return Outcome{}, err
		}
		return Outcome{Identification: &view, Series: series}, nil
	}
	queued, err := s.proposals.Queue(ctx, series, &pick.Result, pick.Provider, series.Name, proposal.QueueOptions{IgnoreRejected: pick.Force})
	if err != nil {
		return Outcome{}, fmt.Errorf("%w: %w", ErrQueue, err)
	}
	return Outcome{Queued: &queued, Series: series}, nil
}
