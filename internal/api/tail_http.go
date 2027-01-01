package api

import (
	"context"
	"yomifolio/internal/application"
	"yomifolio/internal/bookcontent"
	"yomifolio/internal/booksort"
	"yomifolio/internal/config"
	"yomifolio/internal/database"
	"yomifolio/internal/metadata"
	"yomifolio/internal/proposal"
	"yomifolio/internal/scanner"
	"yomifolio/internal/task"
)

// ContentQueries locates content and diagnoses unavailable library storage.
type ContentQueries interface {
	GetLibrary(context.Context, int64) (database.Library, error)
	GetBookCoverPath(context.Context, int64) (string, error)
}
type contentHTTP struct {
	store         ContentQueries
	content       *bookcontent.Service
	imageCache    *bookcontent.MemoryCache
	currentConfig func() config.Config
	engine        *task.Engine
}

// CatalogueMaintenanceStore is the catalogue's retained maintenance boundary.
type CatalogueMaintenanceStore interface {
	GetSeries(context.Context, int64) (database.Series, error)
	SetStaffPick(context.Context, int64, int64, bool) (bool, error)
	UpdateSeriesFavorite(context.Context, database.UpdateSeriesFavoriteParams) error
	UpdateSeriesBookSortMode(context.Context, int64, booksort.Mode) (database.Series, error)
	SaveSeriesManualBookOrder(context.Context, int64, string, []int64) (database.Series, error)
	ResetSeriesManualBookOrder(context.Context, int64, *string, *booksort.Mode) (database.Series, error)
	ReplaceSeriesCustomFields(context.Context, int64, []database.SeriesCustomField) error
	ListSeriesCustomFields(context.Context, int64) ([]database.SeriesCustomField, error)
	RenameTag(context.Context, int64, string) error
	MergeTags(context.Context, int64, int64) error
	DeleteTag(context.Context, int64) error
}
type catalogMaintenanceHTTP struct {
	store                         CatalogueMaintenanceStore
	engine                        *task.Engine
	openPath                      func(string) error
	invalidateDashboardStatsCache func(string)
	publish                       func(application.Refresh)
}

type coverHTTP struct {
	store interface {
		GetBook(context.Context, int64) (database.Book, error)
	}
	scanner                       *scanner.Scanner
	invalidateDashboardStatsCache func(string)
}

// ProposalQueue is independent of the organization review capability.
type ProposalQueue interface {
	Queue(context.Context, database.Series, *metadata.SeriesMetadata, string, string, proposal.QueueOptions) (proposal.QueueResult, error)
}
type providerHTTP struct {
	*providerClients
	store     OrganizationSeriesQuery
	proposals ProposalQueue
}

// providerClients owns only configured external client factories.
type providerClients struct {
	sources         ExternalSources
	currentConfig   func() config.Config
	fetcherFactory  func(string) metadata.Fetcher
	searcherFactory func(string) metadata.Searcher
}
