package api

import (
	"context"
	"net/http"
	"yomifolio/internal/application"
	"yomifolio/internal/application/identification"
	"yomifolio/internal/application/seriesediting"
	"yomifolio/internal/database"
	"yomifolio/internal/organize"
	"yomifolio/internal/proposal"
	"yomifolio/internal/reading"
	"yomifolio/internal/seriesmeta"

	"github.com/go-chi/chi/v5"
)

// Organization capabilities are consumer contracts, not an application or Store mirror.
type CollectionsCapability interface {
	List(ctx context.Context) ([]database.ListCollectionsWithSeriesCountRow, error)
	Members(ctx context.Context, id int64) ([]database.ListCollectionSeriesRow, error)
	Create(ctx context.Context, name, desc string) (int64, error)
	Update(ctx context.Context, id int64, name, desc string) error
	Delete(ctx context.Context, id int64) error
	AddMembers(ctx context.Context, id int64, ids []int64) (int, error)
	AddSelection(ctx context.Context, id, libraryID int64, ids []int64) (added, existing, unavailable int, err error)
	RemoveMember(ctx context.Context, id, sid int64) error
}

type ShelvesCapability interface {
	List(ctx context.Context, libraryID int64) ([]organize.SmartFilter, error)
	Get(ctx context.Context, id int64) (organize.SmartFilter, error)
	Save(ctx context.Context, libraryID int64, req organize.SaveSmartFilter) (organize.SmartFilter, error)
	Update(ctx context.Context, id int64, req organize.SaveSmartFilter) (organize.SmartFilter, error)
	Delete(ctx context.Context, id int64) error
	Members(ctx context.Context, id int64, subject reading.Subject, limit, offset int) (organize.SmartCollectionPage, error)
	Views(ctx context.Context, subject reading.Subject) ([]organize.CollectionView, error)
	PreviewSnapshot(ctx context.Context, id int64, subject reading.Subject, req organize.SmartSnapshotRequest, previewLimit int) (organize.SmartSnapshotPreview, error)
	Snapshot(ctx context.Context, id int64, subject reading.Subject, req organize.SmartSnapshotRequest) (organize.SmartSnapshotResult, error)
}

type ReadingListsCapability interface {
	Page(context.Context, reading.Subject, int64, int64, int64) (organize.ReadingListPage, error)
	List(ctx context.Context) ([]database.ListReadingListsRow, error)
	ForReader(int64, bool) *organize.ReadingLists
	Create(ctx context.Context, name, description string) (database.ReadingList, error)
	Items(ctx context.Context, subject reading.Subject, id int64) ([]organize.ReadingListItem, error)
}

type RelationsCapability interface {
	Create(ctx context.Context, source, target int64, kind string) (organize.CreatedRelation, error)
	Update(ctx context.Context, id int64, kind string) error
	Delete(ctx context.Context, id int64) error
	Graph(ctx context.Context, id int64) ([]database.GetConnectedSeriesRelationsRow, error)
	LibraryGraph(ctx context.Context, id int64) ([]database.GetAllSeriesRelationsForLibraryRow, error)
	List(ctx context.Context, seriesID int64) ([]organize.SeriesRelation, error)
	FranchiseState(ctx context.Context) (organize.FranchiseState, error)
	RetryFranchiseRepair(ctx context.Context) error
}

type MetadataEditor interface {
	Save(context.Context, int64, seriesmeta.ManualInput) (seriesediting.Result, error)
}
type SelectionEditor interface {
	Maintain(context.Context, int64, []int64, seriesmeta.SelectionInput, bool) (seriesediting.MaintenanceResult, error)
	Edit(context.Context, []int64, seriesmeta.SelectionInput) (seriesediting.SelectionResult, error)
}
type ProposalCapability interface {
	ListBySeries(context.Context, int64) (proposal.SeriesProposals, error)
	Inbox(context.Context, proposal.InboxQuery) (proposal.InboxPage, error)
	PendingCount(context.Context, int64) (int64, error)
	Apply(context.Context, int64, proposal.ApplyMode) (proposal.ApplyResult, error)
	Reject(context.Context, int64) (proposal.RejectResult, error)
}

type OrganizationSeriesQuery interface {
	GetSeries(context.Context, int64) (database.Series, error)
}
type StaticCollectionQueries interface {
	GetStaticCollectionView(context.Context, int64) (database.GetStaticCollectionViewRow, error)
	ListStaticCollectionSeriesPaged(context.Context, database.ListStaticCollectionSeriesPagedParams) ([]database.ListStaticCollectionSeriesPagedRow, error)
}

// OrganizationDependencies supplies only metadata and organization capabilities.
// Effects are the existing transport leaves; binding creates no runtime or caches.
type OrganizationDependencies struct {
	Awaiting          func(context.Context, int64, identification.AwaitingQuery) (identification.AwaitingPage, error)
	Collections       CollectionsCapability
	Shelves           ShelvesCapability
	ReadingLists      ReadingListsCapability
	Relations         RelationsCapability
	Proposals         ProposalCapability
	ProposalQueue     ProposalQueue
	Metadata          MetadataEditor
	Selection         SelectionEditor
	Series            OrganizationSeriesQuery
	StaticCollections StaticCollectionQueries
	UnmatchedCount    func(context.Context) (int64, error)
	KOReaderEnabled   func() bool
	Publish           func(application.Refresh)
}

type organizationHTTP struct {
	awaiting          func(context.Context, int64, identification.AwaitingQuery) (identification.AwaitingPage, error)
	collections       CollectionsCapability
	shelves           ShelvesCapability
	lists             ReadingListsCapability
	relations         RelationsCapability
	proposals         ProposalCapability
	metadata          MetadataEditor
	selection         SelectionEditor
	staticCollections StaticCollectionQueries
	unmatchedCount    func(context.Context) (int64, error)
	koreaderEnabled   func() bool
	publish           func(application.Refresh)
}

func newOrganizationHTTP(d OrganizationDependencies) *organizationHTTP {
	return &organizationHTTP{awaiting: d.Awaiting,
		collections: d.Collections, shelves: d.Shelves, lists: d.ReadingLists,
		relations: d.Relations, proposals: d.Proposals,
		metadata: d.Metadata, selection: d.Selection,
		staticCollections: d.StaticCollections, unmatchedCount: d.UnmatchedCount,
		koreaderEnabled: d.KOReaderEnabled, publish: d.Publish,
	}
}
func (*organizationHTTP) currentReadingSubject(r *http.Request) (reading.Subject, error) {
	if user, ok := userFromContext(r.Context()); ok {
		return reading.UserSubject(user.ID)
	}
	return reading.AnonymousSubject(), nil
}

// setupRoutes mounts this family inside the host authentication gate.
func (c *organizationHTTP) setupRoutes(r chi.Router) {
	c.setupRootRoutes(r)
	r.Route("/series", c.setupSeriesRoutes)
}

func (c *organizationHTTP) setupRootRoutes(r chi.Router) {
	c.mountRelations(r)
	c.mountReviews(r)
	c.mountCollections(r)
	c.mountCollectionViews(r)
	c.mountSmartFilters(r)

	c.mountReadingLists(r)
}

// setupSeriesRoutes shares the host series subtree with reader and legacy routes.
func (c *organizationHTTP) setupSeriesRoutes(r chi.Router) {
	c.mountSeriesReviews(r)
	c.mountSeriesEditing(r)
	c.mountSeriesRelations(r)
}

// mountSeriesEditing serves the metadata editor's save inside the shared /api/series subrouter.
func (c *organizationHTTP) mountSeriesEditing(r chi.Router) {
	jsonBodyRoute(r, http.MethodPut, "/info/{seriesId}", http.StatusOK, seriesEditRefusals, c.updateSeriesInfo)
}
