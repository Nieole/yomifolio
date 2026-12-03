package api

import (
	"context"
	"net/http"
	"net/http/cookiejar"
	"testing"

	"yomifolio/internal/database"
)

// TestSessionGateRefusalsCarryACode: what authGate refuses before any route runs answers like a typed
// refusal, a stable code beside the message in the interface language, with its status unchanged.
func TestSessionGateRefusalsCarryACode(t *testing.T) {
	c, store, _, _ := newTestController(t)
	server := newRouteServer(t, c)
	mkTestUser(t, store, "gate-reader", database.RoleRegular)
	hash, err := testPasswordHash("password1")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.CreateUser(context.Background(), database.CreateUserParams{Username: "gate-fresh", PasswordHash: hash, Role: database.RoleRegular, MustChangePassword: true}); err != nil {
		t.Fatal(err)
	}
	jar, _ := cookiejar.New(nil)
	anonymous := &routeSession{t: t, base: server.srv.URL, client: &http.Client{Jar: jar}}
	withoutCSRF := server.signIn("gate-reader")
	withoutCSRF.csrf = ""

	cases := []struct {
		name    string
		session *routeSession
		method  string
		path    string
		status  int
		code    string
	}{
		{"no session", anonymous, http.MethodGet, "/api/libraries", http.StatusUnauthorized, "login_required"},
		{"no CSRF token on a write", withoutCSRF, http.MethodPost, "/api/reading-lists", http.StatusForbidden, "csrf_invalid"},
		{"a reader on an administrator's route", server.signIn("gate-reader"), http.MethodGet, "/api/users", http.StatusForbidden, "admin_required"},
		{"an initial password not changed yet", server.signIn("gate-fresh"), http.MethodGet, "/api/libraries", http.StatusForbidden, "password_change_required"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			tc.session.t = t
			answer := tc.session.refused(tc.method, tc.path, nil, tc.status, tc.code)
			if answer.ZH == "" || answer.EN == "" || answer.ZH == answer.EN {
				t.Fatalf("message zh %q en %q, want one in each interface language", answer.ZH, answer.EN)
			}
		})
	}
}
