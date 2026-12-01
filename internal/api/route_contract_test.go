// The browser contract's structure, read off the real route table: every /api JSON route is typed or
// still waits for its family to migrate, and every refusal code means one thing across the package.

package api

import (
	"net/http"
	"reflect"
	"sort"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
)

// outsideBrowserContract are the /api routes that are not browser JSON routes: the SSE stream and
// the binary downloads keep their own protocols, as does everything under /api/mihon/.
var outsideBrowserContract = map[string]bool{
	"GET /api/events":                          true,
	"GET /api/series/{seriesId}/comicinfo.zip": true,
	"GET /api/books/{bookId}/comicinfo.xml":    true,
	"GET /api/books/{bookId}/file":             true,
	"GET /api/pages/{bookId}/{pageNumber}":     true,
	"GET /api/covers/{bookId}":                 true,
	"GET /api/thumbnails/*":                    true,
}

// unmigratedCeiling is how many routes unmigratedRoutes listed when it was drawn up. The list only
// shrinks: a new /api JSON route registers through the adapter.
const unmigratedCeiling = 189

// unmigratedRoutes are the /api JSON routes still answering through jsonResponse by hand. A family
// that migrates removes its routes here (and its codes from unmigratedRefusalCodes); the list ends
// empty.
var unmigratedRoutes = map[string]bool{
	"GET /api/ai-grouping/reviews":                                                    true,
	"POST /api/ai-grouping/reviews/{reviewId}/apply":                                  true,
	"PUT /api/ai-grouping/reviews/{reviewId}/collections/{collectionId}":              true,
	"POST /api/ai-grouping/reviews/{reviewId}/collections/{collectionId}/apply":       true,
	"POST /api/ai-grouping/reviews/{reviewId}/collections/{collectionId}/reject":      true,
	"POST /api/ai-grouping/reviews/{reviewId}/reject":                                 true,
	"POST /api/auth/change-password":                                                  true,
	"POST /api/auth/login":                                                            true,
	"POST /api/auth/logout":                                                           true,
	"GET /api/auth/me":                                                                true,
	"GET /api/authors/all":                                                            true,
	"GET /api/authors/search":                                                         true,
	"POST /api/auth/setup":                                                            true,
	"GET /api/auth/status":                                                            true,
	"GET /api/book-info/{bookId}":                                                     true,
	"GET /api/book-next/{bookId}":                                                     true,
	"GET /api/book-prev/{bookId}":                                                     true,
	"GET /api/books/{bookId}/bookmarks":                                               true,
	"POST /api/books/{bookId}/bookmarks":                                              true,
	"DELETE /api/books/{bookId}/bookmarks/{bookmarkId}":                               true,
	"POST /api/books/{bookId}/comicinfo":                                              true,
	"POST /api/books/{bookId}/cover":                                                  true,
	"POST /api/books/{bookId}/cover/upload":                                           true,
	"POST /api/books/{bookId}/progress":                                               true,
	"POST /api/books/{bookId}/reading-time":                                           true,
	"POST /api/books/bulk-progress":                                                   true,
	"POST /api/books/bulk-progress/sync":                                              true,
	"GET /api/books/duplicates":                                                       true,
	"POST /api/books/remove":                                                          true,
	"GET /api/books/{seriesId}":                                                       true,
	"GET /api/browse-dirs":                                                            true,
	"GET /api/collections/":                                                           true,
	"POST /api/collections/":                                                          true,
	"DELETE /api/collections/{collectionId}":                                          true,
	"PUT /api/collections/{collectionId}":                                             true,
	"GET /api/collections/{collectionId}/series":                                      true,
	"POST /api/collections/{collectionId}/series":                                     true,
	"DELETE /api/collections/{collectionId}/series/{seriesId}":                        true,
	"GET /api/collection-views":                                                       true,
	"GET /api/collection-views/smart/{filterId}/series":                               true,
	"POST /api/collection-views/smart/{filterId}/snapshot":                            true,
	"GET /api/collection-views/smart/{filterId}/snapshot-preview":                     true,
	"GET /api/franchise-state":                                                        true,
	"GET /api/health/report":                                                          true,
	"GET /api/libraries":                                                              true,
	"POST /api/libraries":                                                             true,
	"DELETE /api/libraries/{libraryId}":                                               true,
	"PUT /api/libraries/{libraryId}":                                                  true,
	"POST /api/libraries/{libraryId}/ai-grouping":                                     true,
	"POST /api/libraries/{libraryId}/cleanup":                                         true,
	"POST /api/libraries/{libraryId}/external-libraries/session":                      true,
	"GET /api/libraries/{libraryId}/external-libraries/session/{sessionId}":           true,
	"GET /api/libraries/{libraryId}/external-libraries/session/{sessionId}/series":    true,
	"POST /api/libraries/{libraryId}/external-libraries/session/{sessionId}/transfer": true,
	"GET /api/libraries/{libraryId}/franchise":                                        true,
	"POST /api/libraries/{libraryId}/relocation-plans":                                true,
	"GET /api/libraries/{libraryId}/relocation-plans/latest":                          true,
	"GET /api/libraries/{libraryId}/relocation-restoration":                           true,
	"POST /api/libraries/{libraryId}/relocation-restoration/checks":                   true,
	"POST /api/libraries/{libraryId}/relocation-restoration/release":                  true,
	"GET /api/libraries/{libraryId}/relocation-source-roots":                          true,
	"POST /api/libraries/{libraryId}/scan":                                            true,
	"GET /api/libraries/{libraryId}/smart-filters/":                                   true,
	"POST /api/libraries/{libraryId}/smart-filters/":                                  true,
	"GET /api/mcp/cleanups/{cleanupId}":                                               true,
	"GET /api/mcp/credentials":                                                        true,
	"POST /api/mcp/credentials":                                                       true,
	"DELETE /api/mcp/credentials/{credentialId}":                                      true,
	"PATCH /api/mcp/credentials/{credentialId}":                                       true,
	"GET /api/mcp/operations":                                                         true,
	"GET /api/mcp/operations/{operationId}":                                           true,
	"POST /api/mcp/operations/{operationId}/cleanup":                                  true,
	"POST /api/mcp/operations/{operationId}/undo":                                     true,
	"GET /api/metadata/providers":                                                     true,
	"GET /api/metadata/reviews":                                                       true,
	"POST /api/metadata/reviews/bulk-apply":                                           true,
	"POST /api/metadata/reviews/bulk-reject":                                          true,
	"POST /api/metadata/reviews/{reviewId}/apply":                                     true,
	"POST /api/metadata/reviews/{reviewId}/reject":                                    true,
	"GET /api/metadata/search":                                                        true,
	"GET /api/pages/{bookId}":                                                         true,
	"GET /api/reading-lists/":                                                         true,
	"POST /api/reading-lists/":                                                        true,
	"DELETE /api/reading-lists/{listId}":                                              true,
	"PUT /api/reading-lists/{listId}":                                                 true,
	"GET /api/reading-lists/{listId}/items":                                           true,
	"POST /api/reading-lists/{listId}/items":                                          true,
	"DELETE /api/reading-lists/{listId}/items/{itemId}":                               true,
	"POST /api/reading-lists/{listId}/items/reorder":                                  true,
	"GET /api/recommendations":                                                        true,
	"DELETE /api/relations/{relationId}":                                              true,
	"PUT /api/relations/{relationId}":                                                 true,
	"GET /api/relocation-operations/{operationId}":                                    true,
	"GET /api/relocation-plans/{planId}":                                              true,
	"POST /api/relocation-plans/{planId}/commit":                                      true,
	"GET /api/relocation-plans/{planId}/details":                                      true,
	"GET /api/reviews/inbox":                                                          true,
	"GET /api/reviews/inbox/summary":                                                  true,
	"GET /api/search":                                                                 true,
	"POST /api/series/bulk-edit":                                                      true,
	"POST /api/series/bulk-progress":                                                  true,
	"POST /api/series/bulk-update":                                                    true,
	"GET /api/series/info/{seriesId}":                                                 true,
	"PUT /api/series/info/{seriesId}":                                                 true,
	"GET /api/series/{libraryId}":                                                     true,
	"GET /api/series/recent-read":                                                     true,
	"GET /api/series/search":                                                          true,
	"GET /api/series/{seriesId}/authors":                                              true,
	"POST /api/series/{seriesId}/comicinfo":                                           true,
	"GET /api/series/{seriesId}/context":                                              true,
	"GET /api/series/{seriesId}/continue":                                             true,
	"GET /api/series/{seriesId}/custom-fields":                                        true,
	"PUT /api/series/{seriesId}/custom-fields":                                        true,
	"GET /api/series/{seriesId}/franchise":                                            true,
	"GET /api/series/{seriesId}/links":                                                true,
	"GET /api/series/{seriesId}/metadata-review":                                      true,
	"POST /api/series/{seriesId}/open-dir":                                            true,
	"GET /api/series/{seriesId}/relations":                                            true,
	"POST /api/series/{seriesId}/relations":                                           true,
	"POST /api/series/{seriesId}/rescan":                                              true,
	"DELETE /api/series/{seriesId}/review":                                            true,
	"GET /api/series/{seriesId}/review":                                               true,
	"PUT /api/series/{seriesId}/review":                                               true,
	"POST /api/series/{seriesId}/scrape":                                              true,
	"POST /api/series/{seriesId}/scrape-apply":                                        true,
	"GET /api/series/{seriesId}/scrape-search":                                        true,
	"GET /api/series/{seriesId}/tags":                                                 true,
	"DELETE /api/smart-filters/{filterId}":                                            true,
	"PUT /api/smart-filters/{filterId}":                                               true,
	"GET /api/stats/activity-heatmap":                                                 true,
	"GET /api/stats/dashboard":                                                        true,
	"GET /api/stats/period":                                                           true,
	"GET /api/stats/reading-time":                                                     true,
	"GET /api/stats/recent-read":                                                      true,
	"GET /api/stats/recommendations":                                                  true,
	"GET /api/stats/streak":                                                           true,
	"GET /api/system/capabilities":                                                    true,
	"POST /api/system/cleanup-thumbnails":                                             true,
	"GET /api/system/client-connections":                                              true,
	"GET /api/system/config":                                                          true,
	"POST /api/system/config":                                                         true,
	"GET /api/system/koreader":                                                        true,
	"POST /api/system/koreader":                                                       true,
	"GET /api/system/koreader/accounts":                                               true,
	"POST /api/system/koreader/accounts":                                              true,
	"DELETE /api/system/koreader/accounts/{accountId}":                                true,
	"POST /api/system/koreader/accounts/{accountId}/rotate-key":                       true,
	"POST /api/system/koreader/accounts/{accountId}/toggle":                           true,
	"POST /api/system/koreader/apply-matching":                                        true,
	"GET /api/system/koreader/devices":                                                true,
	"DELETE /api/system/koreader/progress/{progressId}":                               true,
	"POST /api/system/koreader/rebuild-hashes":                                        true,
	"POST /api/system/koreader/reconcile":                                             true,
	"GET /api/system/koreader/unmatched":                                              true,
	"GET /api/system/logs":                                                            true,
	"DELETE /api/system/page-cache":                                                   true,
	"GET /api/system/page-cache":                                                      true,
	"GET /api/system/performance":                                                     true,
	"POST /api/system/rebuild-file-identities":                                        true,
	"POST /api/system/rebuild-franchises":                                             true,
	"POST /api/system/rebuild-index":                                                  true,
	"POST /api/system/rebuild-initials":                                               true,
	"POST /api/system/rebuild-thumbnails":                                             true,
	"POST /api/system/runs/{runID}/cancel":                                            true,
	"GET /api/system/runs/{runID}/events":                                             true,
	"POST /api/system/runs/{runID}/pause":                                             true,
	"POST /api/system/runs/{runID}/resume":                                            true,
	"GET /api/system/runs/{runID}/samples":                                            true,
	"GET /api/system/storage-io":                                                      true,
	"DELETE /api/system/tasks":                                                        true,
	"GET /api/system/tasks":                                                           true,
	"GET /api/system/tasks/live":                                                      true,
	"POST /api/system/tasks/pause-all":                                                true,
	"POST /api/system/tasks/resume-all":                                               true,
	"GET /api/system/tasks/summary":                                                   true,
	"POST /api/system/tasks/{taskID}/disable":                                         true,
	"POST /api/system/tasks/{taskID}/enable":                                          true,
	"POST /api/system/tasks/{taskID}/retry":                                           true,
	"POST /api/system/test-llm":                                                       true,
	"GET /api/tags/all":                                                               true,
	"GET /api/tags/search":                                                            true,
	"DELETE /api/tags/{tagId}":                                                        true,
	"PATCH /api/tags/{tagId}":                                                         true,
	"POST /api/tags/{tagId}/merge":                                                    true,
	"GET /api/users":                                                                  true,
	"POST /api/users":                                                                 true,
	"DELETE /api/users/{userId}":                                                      true,
	"PATCH /api/users/{userId}":                                                       true,
	"POST /api/users/{userId}/password":                                               true,
}

func routeKey(method, pattern string) string { return method + " " + pattern }

func servedRoutes(t *testing.T) chi.Routes {
	t.Helper()
	c, _, _, _ := newTestController(t)
	r := chi.NewRouter()
	c.SetupRoutes(r)
	return r
}

func TestEveryBrowserJSONRouteIsTypedOrWaitsToMigrate(t *testing.T) {
	routes := servedRoutes(t)
	waiting := map[string]bool{}
	err := chi.Walk(routes, func(method, pattern string, handler http.Handler, _ ...func(http.Handler) http.Handler) error {
		key := routeKey(method, pattern)
		typed, isTyped := handler.(*typedRoute)
		switch {
		case !strings.HasPrefix(pattern, "/api/"), strings.HasPrefix(pattern, "/api/mihon/"), outsideBrowserContract[key]:
		case isTyped:
			if unmigratedRoutes[key] {
				t.Errorf("%s is typed: take it off unmigratedRoutes", key)
			}
			if typed.status != http.StatusOK && typed.status != http.StatusCreated && typed.status != http.StatusAccepted {
				t.Errorf("%s answers %d; a typed route answers 200, 201 for a creation or 202 for a launch", key, typed.status)
			}
		case unmigratedRoutes[key]:
			waiting[key] = true
		default:
			t.Errorf("%s answers JSON without registering through jsonRoute or jsonBodyRoute", key)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	for key := range unmigratedRoutes {
		if !waiting[key] {
			t.Errorf("unmigratedRoutes lists %s, which is not an untyped route any more", key)
		}
	}
	if len(unmigratedRoutes) > unmigratedCeiling {
		t.Errorf("unmigratedRoutes grew to %d past %d; register new routes through the adapter", len(unmigratedRoutes), unmigratedCeiling)
	}
}

func TestContractDeclaresTheTypedRoutesTheServerMounts(t *testing.T) {
	declared := map[string]RouteContract{}
	for _, route := range Contract().Routes {
		declared[routeKey(route.Method, route.Pattern)] = route
	}

	served := map[string]RouteContract{}
	for _, mounted := range typedRoutesOf(servedRoutes(t)) {
		served[routeKey(mounted.Method, mounted.Pattern)] = mounted.RouteContract
	}

	if !reflect.DeepEqual(declared, served) {
		for key, route := range served {
			if declared[key] != route {
				t.Errorf("the server mounts %s as %+v but Contract declares %+v: mount its family in mountTypedFamilies as SetupRoutes does", key, route, declared[key])
			}
		}
		for key := range declared {
			if _, ok := served[key]; !ok {
				t.Errorf("Contract declares %s, which the server does not mount", key)
			}
		}
	}
}

func TestEachRefusalCodeMeansOneThing(t *testing.T) {
	type meaning struct {
		status  int
		message string
		detail  reflect.Type
	}
	tables := []refusalTable{sharedRefusals, {internalRefusal}}
	for _, mounted := range typedRoutesOf(servedRoutes(t)) {
		tables = append(tables, mounted.route.refusals)
	}
	meanings := map[string]meaning{}
	for _, table := range tables {
		for _, row := range table {
			var detail reflect.Type
			if row.detail != nil {
				detail = row.detail.view
			}
			got := meaning{status: row.status, message: row.message, detail: detail}
			if first, seen := meanings[row.code]; seen && first != got {
				t.Errorf("code %q answers both %+v and %+v", row.code, first, got)
			}
			meanings[row.code] = got
			if row.code != internalRefusal.code && !hasBothLanguages(row.message) {
				t.Errorf("code %q reads message %q, which is not in both zh-CN and en-US", row.code, row.message)
			}
			if detail != nil {
				checkDetailType(t, row.code, detail)
			}
		}
	}
	for _, code := range unmigratedRefusalCodes {
		if _, typed := meanings[code]; typed {
			t.Errorf("code %q is answered by a refusal table: take it off unmigratedRefusalCodes", code)
		}
	}
}

func hasBothLanguages(key string) bool {
	found := map[string]bool{}
	for _, table := range messageTables {
		for _, locale := range []string{"zh-CN", "en-US"} {
			if _, ok := table[locale][key]; ok {
				found[locale] = true
			}
		}
	}
	return key != "" && found["zh-CN"] && found["en-US"]
}

// checkDetailType asserts a refusal detail merges into the answer's object without hiding its code
// or message.
func checkDetailType(t *testing.T, code string, detail reflect.Type) {
	t.Helper()
	if detail.Kind() != reflect.Struct {
		t.Errorf("code %q details a %s; a detail is a struct merged beside the code", code, detail)
		return
	}
	for i := 0; i < detail.NumField(); i++ {
		name, _, _ := strings.Cut(detail.Field(i).Tag.Get("json"), ",")
		if name == "code" || name == "error" {
			t.Errorf("code %q details a field named %q, which the answer's own field would hide", code, name)
		}
	}
}

func TestEveryMessageKeyHasBothLanguagesInOneTable(t *testing.T) {
	owner := map[string]int{}
	for i, table := range messageTables {
		keys := map[string]bool{}
		for _, locale := range []string{"zh-CN", "en-US"} {
			for key := range table[locale] {
				keys[key] = true
			}
		}
		sorted := make([]string, 0, len(keys))
		for key := range keys {
			sorted = append(sorted, key)
		}
		sort.Strings(sorted)
		for _, key := range sorted {
			if _, ok := table["zh-CN"][key]; !ok {
				t.Errorf("message table %d lacks the zh-CN text of %q", i, key)
			}
			if _, ok := table["en-US"][key]; !ok {
				t.Errorf("message table %d lacks the en-US text of %q", i, key)
			}
			if other, taken := owner[key]; taken {
				t.Errorf("message key %q is in tables %d and %d", key, other, i)
			}
			owner[key] = i
		}
	}
}
