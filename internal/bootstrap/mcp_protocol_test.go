package bootstrap_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/bootstrap"
)

// TestMCPEndpointRefusesInItsOwnProtocol pins what /mcp answers before any tool runs: plain-text
// HTTP errors that are not browser refusals, whatever the /api routes beside it answer.
func TestMCPEndpointRefusesInItsOwnProtocol(t *testing.T) {
	store, cfg := fixture(t)
	process, err := bootstrap.Open(context.Background(), store, cfg, bootstrap.Options{})
	if err != nil {
		t.Fatal(err)
	}
	defer process.Close()
	router := chi.NewRouter()
	process.HTTP.SetupRoutes(router)

	send := func(publicURL string, authorization ...string) *httptest.ResponseRecorder {
		snapshot := cfg.Snapshot()
		snapshot.MCP.PublicURL = publicURL
		snapshot.MCP.AllowLANHTTP = true
		cfg.Replace(&snapshot)
		r := httptest.NewRequest("POST", "http://127.0.0.1/mcp", strings.NewReader(`{}`))
		r.RemoteAddr = "127.0.0.1:123"
		for _, value := range authorization {
			r.Header.Add("Authorization", value)
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, r)
		return w
	}
	for _, tc := range []struct {
		name   string
		answer *httptest.ResponseRecorder
		status int
		body   string
	}{
		{name: "not published", answer: send(""), status: http.StatusNotFound, body: "404 page not found\n"},
		{name: "foreign authority", answer: send("http://192.168.1.2"), status: http.StatusForbidden, body: "MCP transport access denied\n"},
		{name: "no bearer", answer: send("http://127.0.0.1"), status: http.StatusUnauthorized, body: "MCP credential required\n"},
		{name: "two bearers", answer: send("http://127.0.0.1", "Bearer a", "Bearer b"), status: http.StatusUnauthorized, body: "MCP credential required\n"},
		{name: "unknown bearer", answer: send("http://127.0.0.1", "Bearer ymcp_unknown"), status: http.StatusUnauthorized, body: "MCP credential invalid\n"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			w := tc.answer
			if w.Code != tc.status || w.Body.String() != tc.body {
				t.Fatalf("%d %q, want %d %q", w.Code, w.Body, tc.status, tc.body)
			}
			if got := w.Header().Get("Content-Type"); !strings.HasPrefix(got, "text/plain") {
				t.Fatalf("Content-Type %q, want plain text", got)
			}
			if got := w.Header().Get("Cache-Control"); got != "no-store" {
				t.Fatalf("Cache-Control %q", got)
			}
		})
	}
}
