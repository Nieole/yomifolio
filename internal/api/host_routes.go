package api

import "github.com/go-chi/chi/v5"

func (c *Host) SetupRoutes(r chi.Router) {
	f, admin := c.families, c.administration
	if c.mcp != nil {
		r.Handle("/mcp", c.mcp)
	}
	r.Route("/api", func(r chi.Router) {
		// 多用户会话鉴权（Cookie session + CSRF + 角色）。必须在挂载任何子路由之前 Use，
		// 中间件内部会放行公开鉴权端点（/api/auth/status|setup|login）与阅读协议前缀 /api/mihon/，
		// 首次建管理员前，其余管理端点也必须拒绝访问。
		r.Use(admin.authGate)
		admin.mount(r)
		c.reader.setupRootRoutes(r)
		c.reader.setupMihonRoutes(r)
		c.organizationHTTP.setupRootRoutes(r)

		r.Get("/events", c.events.serveEvents)
		r.Get("/libraries", f.library.getLibraries)
		r.Post("/libraries", f.library.createLibrary)
		r.Put("/libraries/{libraryId}", f.library.updateLibrary)
		r.Post("/libraries/{libraryId}/relocation-plans", f.relocation.createRelocationPlan)
		r.Get("/libraries/{libraryId}/relocation-restoration", f.relocation.getRelocationRestoration)
		r.Post("/libraries/{libraryId}/relocation-restoration/checks", f.relocation.createRestorationCheck)
		r.Post("/libraries/{libraryId}/relocation-restoration/release", f.relocation.releaseRelocationProtection)
		r.Get("/libraries/{libraryId}/relocation-source-roots", f.relocation.relocationSourceRoots)
		r.Get("/libraries/{libraryId}/relocation-plans/latest", f.relocation.latestRelocationPlan)
		r.Get("/relocation-plans/{planId}", f.relocation.getRelocationPlan)
		r.Get("/relocation-plans/{planId}/details", f.relocation.relocationDetails)
		r.Post("/relocation-plans/{planId}/commit", f.relocation.commitRelocationPlan)
		r.Get("/relocation-operations/{operationId}", f.relocation.getRelocationOperation)
		r.Post("/libraries/{libraryId}/scan", f.library.scanLibrary)
		r.Post("/libraries/{libraryId}/external-libraries/session", f.disk.createExternalLibrarySession)
		r.Get("/libraries/{libraryId}/external-libraries/session/{sessionId}", f.disk.getExternalLibrarySession)
		r.Get("/libraries/{libraryId}/external-libraries/session/{sessionId}/series", f.disk.getExternalLibrarySeries)
		r.Post("/libraries/{libraryId}/external-libraries/session/{sessionId}/transfer", f.disk.transferToExternalLibrary)
		r.Post("/libraries/{libraryId}/ai-grouping", f.maintenance.aiGroupingLibrary)
		r.Post("/libraries/{libraryId}/cleanup", f.library.cleanupLibrary)
		r.Delete("/libraries/{libraryId}", f.library.deleteLibrary)
		r.Get("/metadata/search", c.providers.searchMetadata)
		r.Get("/metadata/providers", c.providers.listProviders)

		r.Route("/series", func(r chi.Router) {
			c.reader.setupSeriesRoutes(r)
			r.Post("/bulk-update", c.catalogue.bulkUpdateSeries)
			c.organizationHTTP.setupSeriesRoutes(r)
			r.Post("/{seriesId}/open-dir", c.catalogue.openSeriesDirectory)
			r.Post("/{seriesId}/rescan", f.library.scanSeries)
			r.Post("/{seriesId}/scrape", c.providers.scrapeSeriesMetadata)
			r.Get("/{seriesId}/scrape-search", c.providers.scrapeSearchMetadata)
			r.Post("/{seriesId}/scrape-apply", c.providers.applyScrapedMetadata)

			r.Put("/{seriesId}/custom-fields", c.catalogue.replaceSeriesCustomFields)

			r.Get("/{seriesId}/comicinfo.zip", f.disk.exportSeriesComicInfoArchive)
			r.Post("/{seriesId}/comicinfo", f.disk.writeSeriesComicInfo)
		})

		r.Route("/books", func(r chi.Router) {
			c.reader.setupBooksRoutes(r)
			r.Get("/duplicates", f.removal.getDuplicateBooks)
			r.Post("/remove", f.removal.removeBooks)

			r.Get("/{bookId}/comicinfo.xml", f.disk.exportBookComicInfo)
			r.Post("/{bookId}/comicinfo", f.disk.writeBookComicInfo)
			r.Post("/{bookId}/cover", c.covers.setBookCoverFromPage)
			r.Post("/{bookId}/cover/upload", c.covers.uploadBookCover)
			r.Get("/{bookId}/file", c.content.serveBookFile)

		})

		r.Route("/tags", func(r chi.Router) {
			c.reader.setupTagsRoutes(r)

			r.Patch("/{tagId}", c.catalogue.renameTag)
			r.Post("/{tagId}/merge", c.catalogue.mergeTag)
			r.Delete("/{tagId}", c.catalogue.deleteTag)
		})

		r.Route("/authors", func(r chi.Router) {
			c.reader.setupAuthorsRoutes(r)

		})

		f.storage.mountStorageIO(r)
		c.content.mountPageCache(r)
		f.runs.mountRuns(r)
		r.Post("/system/koreader/apply-matching", f.maintenance.applyKOReaderMatching)
		r.Post("/system/koreader/rebuild-hashes", f.maintenance.rebuildKOReaderHashes)
		r.Post("/system/koreader/reconcile", f.maintenance.reconcileKOReaderProgress)
		f.maintenance.mountRebuilds(r)

		r.Route("/pages", func(r chi.Router) {
			r.Get("/{bookId}", c.content.getPagesByBook)
			r.Get("/{bookId}/{pageNumber}", c.content.servePageImage)
		})

		r.Route("/covers", func(r chi.Router) {
			r.Get("/{bookId}", c.content.serveCoverImage)
		})

		// 通用静态直接下发，适配首卷封面作为系列代表图（支持二级哈希子目录）
		r.Get("/thumbnails/*", c.content.serveThumbnailImage)
	})
}
