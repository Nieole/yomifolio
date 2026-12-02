// 浏览器契约的清单：从路由树上读出经 adapter 登记的路由与它们可能的拒绝，供结构测试与 cmd/tsgen 使用。

package api

import (
	"net/http"
	"reflect"
	"sort"

	"github.com/go-chi/chi/v5"
)

// RouteContract is one typed JSON route as the browser contract declares it.
type RouteContract struct {
	Method  string
	Pattern string
	Status  int
	View    reflect.Type
	// Input is the JSON body the route reads; nil when it reads none.
	Input reflect.Type
}

// RefusalContract is one code a browser request can be refused with, and the type of the detail
// that refusal carries (nil when it carries none).
type RefusalContract struct {
	Code   string
	Detail reflect.Type
}

// BrowserContract is what cmd/tsgen generates the frontend's contract types from: the typed routes,
// and every refusal code, sorted, with its detail type.
type BrowserContract struct {
	Routes   []RouteContract
	Refusals []RefusalContract
}

// unmigratedRefusalCodes are the refusal codes handlers outside the adapter still write by hand, so
// the frontend may branch on them. A family that migrates moves its codes into its refusal table;
// the list ends empty.
var unmigratedRefusalCodes = []string{}

// Contract reads the browser contract off the typed routes, without any dependency.
func Contract() BrowserContract {
	r := chi.NewRouter()
	mountTypedFamilies(r)
	var contract BrowserContract
	details := map[string]reflect.Type{}
	add := func(row refusal) {
		if row.detail != nil {
			details[row.code] = row.detail.view
		} else if _, seen := details[row.code]; !seen {
			details[row.code] = nil
		}
	}
	for _, row := range sharedRefusals {
		add(row)
	}
	add(internalRefusal)
	for _, mounted := range typedRoutesOf(r) {
		contract.Routes = append(contract.Routes, mounted.RouteContract)
		for _, row := range mounted.route.refusals {
			add(row)
		}
	}
	for _, code := range unmigratedRefusalCodes {
		add(refusal{code: code})
	}
	for code, detail := range details {
		contract.Refusals = append(contract.Refusals, RefusalContract{Code: code, Detail: detail})
	}
	sort.Slice(contract.Refusals, func(i, j int) bool { return contract.Refusals[i].Code < contract.Refusals[j].Code })
	return contract
}

// mountTypedFamilies mounts every family that registers typed routes, with nil receivers, at the
// paths Host.SetupRoutes mounts them. A family joins here when its first route is typed; its mount
// method may only take method values of its receiver, never read its fields.
func mountTypedFamilies(r chi.Router) {
	r.Route("/api", func(r chi.Router) {
		(*administrationHTTP)(nil).mountIdentification(r)
		(*libraryHTTP)(nil).mountLibraries(r)
		(*relocationHTTP)(nil).mountRelocation(r)
		(*diskHTTP)(nil).mountExternalLibraries(r)
		(*administrationHTTP)(nil).mountSession(r)
		(*administrationHTTP)(nil).mountAccounts(r)
		(*administrationHTTP)(nil).mountSettings(r)
		(*administrationHTTP)(nil).mountKOReader(r)
		(*administrationHTTP)(nil).mountMCPAdministration(r)
		(*ReaderHTTP)(nil).mountSearch(r)
		(*ReaderHTTP)(nil).mountBookInfoViews(r)
		(*providerHTTP)(nil).mountMetadataSources(r)
		// Families share the /series, /books and /tags subrouters as Host.SetupRoutes shares them: chi
		// mounts a prefix once.
		r.Route("/series", func(r chi.Router) {
			(*ReaderHTTP)(nil).mountSeriesViews(r)
			(*organizationHTTP)(nil).mountSeriesRelations(r)
			(*providerHTTP)(nil).mountSeriesScrape(r)
			(*organizationHTTP)(nil).mountSeriesEditing(r)
			(*catalogMaintenanceHTTP)(nil).mountSeriesMaintenance(r)
			(*libraryHTTP)(nil).mountSeriesScan(r)
			(*diskHTTP)(nil).mountSeriesComicInfo(r)
			(*organizationHTTP)(nil).mountSeriesReviews(r)
			(*catalogMaintenanceHTTP)(nil).mountSeriesFavorites(r)
		})
		r.Route("/books", func(r chi.Router) {
			(*ReaderHTTP)(nil).mountBookViews(r)
			(*removalHTTP)(nil).mountBookRemoval(r)
			(*diskHTTP)(nil).mountBookComicInfo(r)
			(*coverHTTP)(nil).mountCovers(r)
		})
		r.Route("/tags", func(r chi.Router) {
			(*ReaderHTTP)(nil).mountTagViews(r)
			(*catalogMaintenanceHTTP)(nil).mountTagEdits(r)
		})
		r.Route("/authors", (*ReaderHTTP)(nil).mountAuthorViews)
		(*ReaderHTTP)(nil).mountInsights(r)
		(*runsHTTP)(nil).mountRuns(r)
		(*maintenanceHTTP)(nil).mountRebuilds(r)
		(*maintenanceHTTP)(nil).mountKOReaderRuns(r)
		(*contentHTTP)(nil).mountPageCache(r)
		(*contentHTTP)(nil).mountPageList(r)
		(*storageHTTP)(nil).mountStorageIO(r)
		(*organizationHTTP)(nil).mountRelations(r)
		(*organizationHTTP)(nil).mountReadingLists(r)
		(*organizationHTTP)(nil).mountCollections(r)
		(*organizationHTTP)(nil).mountSmartFilters(r)
		(*organizationHTTP)(nil).mountCollectionViews(r)
		(*organizationHTTP)(nil).mountReviews(r)
		(*maintenanceHTTP)(nil).mountAIGrouping(r)
	})
}

// mountedRoute is a typed route found on a router, with the pattern it is mounted at.
type mountedRoute struct {
	RouteContract
	route *typedRoute
}

// typedRoutesOf lists the typed routes on router, sorted by pattern and method.
func typedRoutesOf(router chi.Routes) []mountedRoute {
	var out []mountedRoute
	_ = chi.Walk(router, func(method, pattern string, handler http.Handler, _ ...func(http.Handler) http.Handler) error {
		if route, ok := handler.(*typedRoute); ok {
			out = append(out, mountedRoute{
				RouteContract: RouteContract{Method: method, Pattern: pattern, Status: route.status, View: route.view, Input: route.input},
				route:         route,
			})
		}
		return nil
	})
	sort.Slice(out, func(i, j int) bool {
		if out[i].Pattern != out[j].Pattern {
			return out[i].Pattern < out[j].Pattern
		}
		return out[i].Method < out[j].Method
	})
	return out
}
