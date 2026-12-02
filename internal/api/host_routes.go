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
		c.reader.mountSearch(r)
		c.reader.setupRootRoutes(r)
		c.reader.setupMihonRoutes(r)
		c.organizationHTTP.setupRootRoutes(r)

		r.Get("/events", c.events.serveEvents)
		f.library.mountLibraries(r)
		f.relocation.mountRelocation(r)
		f.disk.mountExternalLibraries(r)
		r.Post("/libraries/{libraryId}/ai-grouping", f.maintenance.aiGroupingLibrary)
		c.providers.mountMetadataSources(r)

		r.Route("/series", func(r chi.Router) {
			c.reader.setupSeriesRoutes(r)
			c.providers.mountSeriesScrape(r)
			r.Post("/bulk-update", c.catalogue.bulkUpdateSeries)
			c.organizationHTTP.setupSeriesRoutes(r)
			c.catalogue.mountSeriesMaintenance(r)
			f.library.mountSeriesScan(r)
			f.disk.mountSeriesComicInfo(r)

			r.Get("/{seriesId}/comicinfo.zip", f.disk.exportSeriesComicInfoArchive)
		})

		r.Route("/books", func(r chi.Router) {
			c.reader.setupBooksRoutes(r)
			f.removal.mountBookRemoval(r)
			f.disk.mountBookComicInfo(r)
			c.covers.mountCovers(r)

			r.Get("/{bookId}/comicinfo.xml", f.disk.exportBookComicInfo)
			r.Get("/{bookId}/file", c.content.serveBookFile)
		})

		r.Route("/tags", func(r chi.Router) {
			c.reader.mountTagViews(r)
			c.catalogue.mountTagEdits(r)
		})

		r.Route("/authors", c.reader.mountAuthorViews)

		f.storage.mountStorageIO(r)
		c.content.mountPageCache(r)
		f.runs.mountRuns(r)
		f.maintenance.mountKOReaderRuns(r)
		f.maintenance.mountRebuilds(r)

		c.content.mountPageList(r)
		r.Get("/pages/{bookId}/{pageNumber}", c.content.servePageImage)

		r.Route("/covers", func(r chi.Router) {
			r.Get("/{bookId}", c.content.serveCoverImage)
		})

		// 通用静态直接下发，适配首卷封面作为系列代表图（支持二级哈希子目录）
		r.Get("/thumbnails/*", c.content.serveThumbnailImage)
	})
}
