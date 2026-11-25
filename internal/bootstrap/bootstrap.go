// Package bootstrap is the production composition root for application resources and HTTP adapters.
// It registers capabilities and restores consistency before exposing a ready process.
package bootstrap

import (
	"context"
	"log/slog"
	"time"
	"yomifolio/internal/application/delegated"
	"yomifolio/internal/application/enrichment"
	"yomifolio/internal/application/identification"
	"yomifolio/internal/seriesmeta"

	"yomifolio/internal/api"
	"yomifolio/internal/application/runtime"
	"yomifolio/internal/application/seriesediting"
	"yomifolio/internal/bookcontent"
	"yomifolio/internal/config"
	"yomifolio/internal/dashboard"
	"yomifolio/internal/database"
	"yomifolio/internal/organize"
	"yomifolio/internal/recommendation"
	"yomifolio/internal/runtimecfg"
	"yomifolio/internal/scanner"
	"yomifolio/internal/task"
)

// Options controls process inputs and scheduling at the production assembly seam.
type Options struct {
	Sources     api.ExternalSources
	ConfigPath  string
	Scanner     *scanner.Scanner
	Tasks       task.Config
	WatchConfig func(string, *config.Manager) (runtime.ConfigWatch, error)
	// Now is the identification module's clock; nil uses the real clock.
	Now func() time.Time
}

// Process owns the assembled application and its HTTP host. Application is the
// composition result for embedded callers, never an HTTP handler dependency.
type Process struct {
	Application *runtime.Runtime
	HTTP        *api.Host
}

// Open assembles one graph, restores consistency and interrupted runs, then opens inputs.
// On failure every constructed process resource is closed and no HTTP host is returned.
// The caller retains ownership of the supplied database connection and process log file.
func Open(ctx context.Context, store database.Store, cfg *config.Manager, options Options) (*Process, error) {
	resources := runtimecfg.NewResources()
	transport := api.NewTransportWithSources(cfg, options.Sources)
	memory := bookcontent.NewMemoryCache(bookcontent.DefaultImageCacheBytes)
	content := bookcontent.New(func(ctx context.Context, id int64) (bookcontent.Source, error) {
		book, err := store.GetBook(ctx, id)
		return bookcontent.Source{ID: book.ID, LibraryID: book.LibraryID, Path: book.Path, CoverPath: book.CoverPath.String, FileModifiedAt: book.FileModifiedAt, Size: book.Size, PageCount: book.PageCount}, err
	}, cfg.Snapshot, memory, 512, 128)
	effects := transport.RuntimeEffects()
	app, err := runtime.New(store, cfg, runtime.Options{ConfigPath: options.ConfigPath, Scanner: options.Scanner, Resources: resources, Tasks: transport.TaskOptions(options.Tasks), Effects: effects, WatchConfig: options.WatchConfig})
	if err != nil {
		resources.Close()
		return nil, err
	}
	stats := dashboard.New()
	reader := api.NewReaderCapabilities(store, app.Relations, app.Proposals, app.Engine, func() { stats.InvalidateVolatile("reading") })
	delegatedService := delegated.NewWithDiscoveryAndRuns(delegated.NewSQLStore(store.DB()), content, app.Engine, delegated.RunAccess{Engine: app.Engine, Scans: app.Scans, Libraries: store}).WithMatching(&delegated.MatchingAccess{Store: store, Config: cfg.Snapshot, Source: options.Sources.MetadataProvider, Start: app.Runs.Start}).WithModelBudgets(&delegated.ModelBudgetAccess{DB: store.DB(), Config: cfg.Snapshot, AI: options.Sources.ConfiguredAI, Start: app.Runs.Start})
	enrichmentService := enrichment.New(store.DB(), delegatedService, func() { effects.InvalidateStats("metadata_enrichment"); effects.Publish("refresh") }).WithCovers(enrichment.CoverAccess{Images: delegatedService, Config: cfg.Snapshot}).WithCleanup(enrichment.CleanupAccess{Delegated: delegatedService, Start: app.Runs.Start}).WithRelations(app.Relations.ScheduleRebuild)
	identificationService := identification.New(store.DB(), delegatedService, options.Now).WithCoverTransport(options.Sources.CoverTransport).WithPrefetch(identification.PrefetchAccess{Config: cfg.Snapshot, Source: options.Sources.MetadataProvider, Start: app.Runs.Start, ComicInfo: delegatedService.BookComicInfo, Unthrottled: options.Sources.Unthrottled}).
		WithEnrichment(enrichmentService, func() []string { return config.SourcePriority(cfg.Snapshot()) }).
		WithTagPolicy(func() seriesmeta.TagPolicy {
			minVotes, blocklist, maxAdded := config.TagPolicy(cfg.Snapshot())
			return seriesmeta.TagPolicy{MinVotes: minVotes, Blocklist: blocklist, MaxAdded: maxAdded}
		})
	enrichmentService.WithIdentifiedAuthors(identificationService.IdentifiedAuthors)
	if err := identificationService.DeriveHistory(ctx); err != nil {
		app.Close()
		return nil, err
	}
	app.Scans.SetLibraryScanned(identificationService.ChainPrefetch)
	app.Scanner.SetArrivalCallback(func(ctx context.Context, arrivals []scanner.BookArrival) {
		for _, a := range arrivals {
			if marked, err := identificationService.ReviewArrival(ctx, a.SeriesID, a.ComicInfoSeries); err != nil {
				slog.WarnContext(ctx, "Identification recheck of new book failed", "series_id", a.SeriesID, "error", err)
			} else if marked {
				slog.InfoContext(ctx, "New book contradicts series identification; marked for recheck", "series_id", a.SeriesID, "comicinfo_series", a.ComicInfoSeries)
			}
		}
	})
	host := transport.Bind(api.HostDependencies{
		Catalogue: store, CoverQueries: store,
		Reading: api.ReadingDependencies{ContentQueries: store, StatisticsQueries: store, Capabilities: reader, Content: content, ImageCache: memory, Statistics: stats, Recommendations: recommendation.New(24 * time.Hour)},
		Organization: api.OrganizationDependencies{
			Relations: app.Relations, Proposals: app.Proposals, ProposalQueue: app.Proposals,
			Collections: organize.NewCollections(store), Shelves: organize.NewSmartCollections(store), ReadingLists: organize.NewReadingLists(store),
			Grouping: organize.NewAIGrouping(store, func() { effects.Publish("refresh") }), GroupingQueries: store, Series: store, StaticCollections: store,
			Metadata: seriesediting.New(seriesediting.NewSQLStore(store)), Selection: seriesediting.NewSelection(seriesediting.NewSQLStore(store), func() { effects.InvalidateStats("bulk_edit") }),
			UnmatchedCount: store.CountUnmatchedKOReaderProgress, KOReaderEnabled: func() bool { return cfg.Snapshot().KOReader.Enabled }, Publish: effects.Publish,
		},
		Libraries:      api.LibraryDependencies{Removal: store, Initials: store, Queries: store, ComicInfo: store, Management: app.LibraryManagement, Scans: app.Scans, Maintenance: app.Maintenance, Moves: app.Moves, Disk: app.Disk, Intelligence: app.Intelligence, Prefetch: identificationService, External: app.External, Relocation: app.Relocation, Scanner: app.Scanner, Runs: api.RunDependencies{Engine: app.Engine, Runs: app.Runs, Store: app.Tasks, Registry: app.Registry}},
		Administration: api.AdministrationDependencies{Delegated: delegatedService, Enrichment: enrichmentService, Identification: identificationService, Configuration: app.Configuration, Store: store, Manager: cfg, KOReader: app.KOReader},
		Lifecycle:      app,
	})
	if err := app.Start(ctx); err != nil {
		app.Close()
		return nil, err
	}
	return &Process{Application: app, HTTP: host}, nil
}

func (p *Process) Close() { p.Application.Close() }
func (p *Process) Shutdown(ctx context.Context, drain func(context.Context) error) error {
	return p.Application.Shutdown(ctx, drain)
}
