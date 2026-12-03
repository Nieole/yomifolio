// The adapter's own guarantees, observed through a probe route mounted behind the real authGate:
// what every typed route answers regardless of its family.

package api

import (
	"bytes"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"reflect"
	"strconv"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/database"
)

type probeShelf struct {
	Books []string `json:"books"`
	Path  string   `json:"path"`
}

type probeView struct {
	Names   []string              `json:"names"`
	Shelves []probeShelf          `json:"shelves"`
	ByName  map[string]probeShelf `json:"by_name"`
	Lead    *probeShelf           `json:"lead"`
}

// newProbeServer serves the fixture's routes plus the probe routes mount adds, with an
// administrator "admin" and a regular account "reader".
func newProbeServer(t *testing.T, mount func(chi.Router)) *routeServer {
	t.Helper()
	c, store, _, _ := newTestController(t)
	mkTestUser(t, store, "admin", database.RoleAdmin)
	mkTestUser(t, store, "reader", database.RoleRegular)
	return newRouteServer(t, c, func(r chi.Router) { mount(r.With(c.admin.authGate)) })
}

func TestTypedRouteAnswersListsAsArraysNeverNull(t *testing.T) {
	server := newProbeServer(t, func(r chi.Router) {
		jsonRoute(r, http.MethodGet, "/api/probe/view", http.StatusOK, nil, func(*http.Request) (probeView, error) {
			return probeView{
				ByName: map[string]probeShelf{"a": {}},
				Lead:   &probeShelf{},
			}, nil
		})
	})

	body := server.signIn("admin").call(http.MethodGet, "/api/probe/view", nil, http.StatusOK, nil)

	want := `{"names":[],"shelves":[],"by_name":{"a":{"books":[],"path":""}},"lead":{"books":[],"path":""}}` + "\n"
	if string(body) != want {
		t.Fatalf("body\n%s\nwant\n%s", body, want)
	}
}

func TestTypedRouteHidesHostPathsFromRegularUsers(t *testing.T) {
	server := newProbeServer(t, func(r chi.Router) {
		jsonRoute(r, http.MethodGet, "/api/probe/view", http.StatusOK, nil, func(*http.Request) (probeView, error) {
			return probeView{Shelves: []probeShelf{{Path: "/srv/comics/a"}}, Lead: &probeShelf{Path: "/srv/comics/b"}}, nil
		})
	})

	var regular, admin probeView
	server.signIn("reader").call(http.MethodGet, "/api/probe/view", nil, http.StatusOK, &regular)
	server.signIn("admin").call(http.MethodGet, "/api/probe/view", nil, http.StatusOK, &admin)

	if regular.Shelves[0].Path != "" || regular.Lead.Path != "" {
		t.Fatalf("a regular account read host paths %+v %+v", regular.Shelves, regular.Lead)
	}
	if admin.Shelves[0].Path != "/srv/comics/a" || admin.Lead.Path != "/srv/comics/b" {
		t.Fatalf("the administrator lost host paths %+v %+v", admin.Shelves, admin.Lead)
	}
}

// probeBusy is a domain error that carries what its refusal details.
type probeBusy struct{ holders []int64 }

func (e *probeBusy) Error() string { return "busy" }

type probeHolders struct {
	Holders []int64  `json:"holders"`
	Paths   []string `json:"paths"`
	Path    string   `json:"path"`
}

var errProbeGone = errors.New("probe gone")

var probeRefusals = refusalTable{
	{err: errProbeGone, status: http.StatusNotFound, code: "series_not_found", message: "series.not_found"},
	{status: http.StatusConflict, code: "probe_busy", message: "auth.forbidden", detail: detailOf(func(e *probeBusy) probeHolders {
		return probeHolders{Holders: e.holders, Path: "/srv/comics"}
	})},
}

func probeFailing(err error) func(chi.Router) {
	return func(r chi.Router) {
		jsonRoute(r, http.MethodGet, "/api/probe/fail", http.StatusOK, probeRefusals, func(*http.Request) (probeView, error) {
			return probeView{}, err
		})
	}
}

func TestTypedRouteRefusesInTheRequestLanguage(t *testing.T) {
	server := newProbeServer(t, probeFailing(fmt.Errorf("load: %w", errProbeGone)))

	got := server.signIn("admin").refused(http.MethodGet, "/api/probe/fail", nil, http.StatusNotFound, "series_not_found")

	if got.ZH != "系列不存在。" || got.EN != "Series not found." {
		t.Fatalf("messages %q / %q", got.ZH, got.EN)
	}
}

func TestTypedRouteSharesTheLibraryUnavailableRefusal(t *testing.T) {
	server := newProbeServer(t, probeFailing(fmt.Errorf("launch: %w", errLibraryUnavailable)))

	got := server.signIn("admin").refused(http.MethodGet, "/api/probe/fail", nil, http.StatusServiceUnavailable, "library_unavailable")

	if got.Header.Get("Retry-After") != "1" {
		t.Fatalf("Retry-After %q", got.Header.Get("Retry-After"))
	}
	if got.ZH == "" || got.EN == "" || got.ZH == got.EN {
		t.Fatalf("messages %q / %q", got.ZH, got.EN)
	}
}

func TestTypedRouteRefusalCarriesItsDetailBesideTheCode(t *testing.T) {
	server := newProbeServer(t, probeFailing(fmt.Errorf("save: %w", &probeBusy{holders: []int64{7}})))

	admin := server.signIn("admin").refused(http.MethodGet, "/api/probe/fail", nil, http.StatusConflict, "probe_busy")
	regular := server.signIn("reader").refused(http.MethodGet, "/api/probe/fail", nil, http.StatusConflict, "probe_busy")

	if !reflect.DeepEqual(admin.Body["holders"], []any{float64(7)}) || !reflect.DeepEqual(admin.Body["paths"], []any{}) || admin.Body["path"] != "/srv/comics" {
		t.Fatalf("admin detail %v", admin.Body)
	}
	if regular.Body["path"] != "" {
		t.Fatalf("a regular account read the detail's host path %v", regular.Body)
	}
}

func TestTypedRouteAnswersUnnamedErrorsAsInternalWithoutTheirText(t *testing.T) {
	var logged bytes.Buffer
	previous := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&logged, nil)))
	t.Cleanup(func() { slog.SetDefault(previous) })
	server := newProbeServer(t, probeFailing(errors.New("disk on fire under /srv/comics")))

	got := server.signIn("admin").refused(http.MethodGet, "/api/probe/fail", nil, http.StatusInternalServerError, "internal")

	if _, has := got.Body["error"]; has || len(got.Body) != 1 {
		t.Fatalf("internal refusal %v", got.Body)
	}
	if !strings.Contains(logged.String(), "disk on fire under /srv/comics") {
		t.Fatalf("the error was not logged:\n%s", logged.String())
	}
}

type probeInput struct {
	Name string `json:"name"`
}

func probeEcho(r chi.Router) {
	echo := func(_ *http.Request, in probeInput) (probeInput, error) { return in, nil }
	jsonBodyRoute(r, http.MethodPost, "/api/probe/echo", http.StatusCreated, nil, echo, bodyLimit(64))
	jsonBodyRoute(r, http.MethodPost, "/api/probe/echo-optional", http.StatusAccepted, nil, echo, optionalBody)
	jsonBodyRoute(r, http.MethodPost, "/api/probe/echo-strict", http.StatusOK, nil, echo, knownFieldsOnly)
}

func TestTypedRouteRefusesBodiesThatDoNotDecode(t *testing.T) {
	session := newProbeServer(t, probeEcho).signIn("admin")

	var echoed probeInput
	session.call(http.MethodPost, "/api/probe/echo", `{"name":"Sierra"}`, http.StatusCreated, &echoed)
	if echoed.Name != "Sierra" {
		t.Fatalf("echoed %+v", echoed)
	}
	for _, body := range []string{`{"name":`, `[1]`, ``, `{"name":"` + strings.Repeat("x", 64) + `"}`} {
		got := session.refused(http.MethodPost, "/api/probe/echo", body, http.StatusBadRequest, "invalid_body")
		if got.ZH != "参数无效：请求内容的格式不对。" || got.EN != "Invalid parameter: the request body is malformed." {
			t.Fatalf("body %q messages %q / %q", body, got.ZH, got.EN)
		}
	}
}

func TestTypedRouteWithOptionalBodyReadsAnEmptyOneAsTheZeroInput(t *testing.T) {
	session := newProbeServer(t, probeEcho).signIn("admin")

	var echoed probeInput
	session.call(http.MethodPost, "/api/probe/echo-optional", ``, http.StatusAccepted, &echoed)
	if echoed != (probeInput{}) {
		t.Fatalf("echoed %+v", echoed)
	}
	session.refused(http.MethodPost, "/api/probe/echo-optional", `{"name":`, http.StatusBadRequest, "invalid_body")
}

func TestTypedRouteWithKnownFieldsOnlyRefusesABodyNamingAnyOther(t *testing.T) {
	session := newProbeServer(t, probeEcho).signIn("admin")

	var echoed probeInput
	session.call(http.MethodPost, "/api/probe/echo-strict", `{"name":"Sierra"}`, http.StatusOK, &echoed)
	if echoed.Name != "Sierra" {
		t.Fatalf("echoed %+v", echoed)
	}
	session.refused(http.MethodPost, "/api/probe/echo-strict", `{"name":"Sierra","nmae":"typo"}`, http.StatusBadRequest, "invalid_body")
	session.call(http.MethodPost, "/api/probe/echo", `{"name":"Sierra","nmae":"typo"}`, http.StatusCreated, &echoed)
}

func TestTypedRouteRefusesPathIDsThatAreNotPositive(t *testing.T) {
	session := newProbeServer(t, func(r chi.Router) {
		jsonRoute(r, http.MethodGet, "/api/probe/items/{itemId}", http.StatusOK, nil, func(r *http.Request) (probeInput, error) {
			id, err := parseID(r, "itemId")
			return probeInput{Name: strconv.FormatInt(id, 10)}, err
		})
	}).signIn("admin")

	var item probeInput
	session.call(http.MethodGet, "/api/probe/items/12", nil, http.StatusOK, &item)
	if item.Name != "12" {
		t.Fatalf("item %+v", item)
	}
	for _, id := range []string{"0", "-3", "abc", "99999999999999999999"} {
		got := session.refused(http.MethodGet, "/api/probe/items/"+id, nil, http.StatusBadRequest, "invalid_id")
		if got.ZH != "参数无效：ID 不是有效的编号。" || got.EN != "Invalid parameter: the ID is not a valid number." {
			t.Fatalf("id %q messages %q / %q", id, got.ZH, got.EN)
		}
	}
}

func TestTypedRouteSharesTheRefusalsOfAStartThatCannotRun(t *testing.T) {
	for _, tc := range []struct {
		err    error
		status int
		code   string
	}{
		{errTaskAlreadyRunning, http.StatusConflict, "task_already_running"},
		{database.ErrLibraryProtected, http.StatusConflict, "relocation_protected"},
	} {
		server := newProbeServer(t, probeFailing(fmt.Errorf("launch: %w", tc.err)))

		got := server.signIn("admin").refused(http.MethodGet, "/api/probe/fail", nil, tc.status, tc.code)

		if got.ZH == "" || got.EN == "" || got.ZH == got.EN || got.Header.Get("Retry-After") != "" {
			t.Fatalf("%s: messages %q / %q, Retry-After %q", tc.code, got.ZH, got.EN, got.Header.Get("Retry-After"))
		}
	}
}
