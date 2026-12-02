// The browser contract's structure, read off the real route table: every /api JSON route is typed,
// and every refusal code means one thing across the package.

package api

import (
	"database/sql"
	"errors"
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

func routeKey(method, pattern string) string { return method + " " + pattern }

func servedRoutes(t *testing.T) chi.Routes {
	t.Helper()
	c, _, _, _ := newTestController(t)
	r := chi.NewRouter()
	c.SetupRoutes(r)
	return r
}

func TestEveryBrowserJSONRouteIsTyped(t *testing.T) {
	err := chi.Walk(servedRoutes(t), func(method, pattern string, handler http.Handler, _ ...func(http.Handler) http.Handler) error {
		key := routeKey(method, pattern)
		typed, isTyped := handler.(*typedRoute)
		switch {
		case !strings.HasPrefix(pattern, "/api/"), strings.HasPrefix(pattern, "/api/mihon/"), outsideBrowserContract[key]:
		case !isTyped:
			t.Errorf("%s answers JSON without registering through jsonRoute or jsonBodyRoute", key)
		case typed.status != http.StatusOK && typed.status != http.StatusCreated && typed.status != http.StatusAccepted:
			t.Errorf("%s answers %d; a typed route answers 200, 201 for a creation or 202 for a launch", key, typed.status)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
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

// TestNoRefusalAnswersAMissingRowOfAnyQuery keeps sql.ErrNoRows out of the refusal tables: a row for
// it answers every missing row anywhere in the call chain with one "not found", so the use case that
// knows which thing is missing returns its domain error (as database.ErrLibraryNotFound) and the
// table answers that. relocation_not_found is the one exception: the relocation store's lookups return
// sql.ErrNoRows as they are, and that refusal's text names the library, the check and the operation
// alike.
func TestNoRefusalAnswersAMissingRowOfAnyQuery(t *testing.T) {
	tables := []refusalTable{sharedRefusals}
	routes := []string{"shared"}
	for _, mounted := range typedRoutesOf(servedRoutes(t)) {
		tables = append(tables, mounted.route.refusals)
		routes = append(routes, routeKey(mounted.Method, mounted.Pattern))
	}
	for i, table := range tables {
		for _, row := range table {
			if errors.Is(row.err, sql.ErrNoRows) && row.code != "relocation_not_found" {
				t.Errorf("%s answers sql.ErrNoRows with %s; answer the use case's domain error instead", routes[i], row.code)
			}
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
