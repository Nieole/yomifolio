// The browser session through Host.SetupRoutes: what the status probe, setup, login, logout and the
// password change answer, in both interface languages, and which of them start or end the session.

package api

import (
	"encoding/json"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"testing"

	"yomifolio/internal/database"
)

// browser is a routeSession that has not signed in: no session cookie, no CSRF token.
func (s *routeServer) browser() *routeSession {
	jar, _ := cookiejar.New(nil)
	return &routeSession{t: s.t, base: s.srv.URL, client: &http.Client{Jar: jar}}
}

// sessionCookieOf is the session cookie the session's jar holds for the server, "" when none.
func (s *routeSession) sessionCookie() string {
	u, _ := url.Parse(s.base)
	for _, cookie := range s.client.Jar.Cookies(u) {
		if cookie.Name == sessionCookieName {
			return cookie.Value
		}
	}
	return ""
}

type sessionAnswer struct {
	User struct {
		ID                 int64  `json:"id"`
		Username           string `json:"username"`
		Role               string `json:"role"`
		MustChangePassword bool   `json:"must_change_password"`
	} `json:"user"`
	CSRFToken string `json:"csrf_token"`
}

func TestLoginWithAWrongPasswordIsRefusedAsInvalidCredentials(t *testing.T) {
	c, store, _, _ := newTestController(t)
	mkTestUser(t, store, "reader", database.RoleRegular)
	browser := newRouteServer(t, c).browser()

	answer := browser.refused(http.MethodPost, "/api/auth/login", map[string]string{"username": "reader", "password": "wrong-password"}, http.StatusUnauthorized, "invalid_credentials")

	if answer.ZH != "用户名或密码不正确。" || answer.EN != "Incorrect username or password." {
		t.Fatalf("invalid credentials reads %q / %q", answer.ZH, answer.EN)
	}
	if browser.sessionCookie() != "" {
		t.Fatal("a refused login started a session")
	}
}

func TestLoginAnswersTheSessionWithTheCSRFTokenItsWritesNeed(t *testing.T) {
	c, store, _, _ := newTestController(t)
	mkTestUser(t, store, "reader", database.RoleRegular)
	browser := newRouteServer(t, c).browser()

	var login sessionAnswer
	browser.call(http.MethodPost, "/api/auth/login", map[string]string{"username": "reader", "password": "password1"}, http.StatusOK, &login)

	if login.CSRFToken == "" || login.User.Username != "reader" || login.User.Role != "regular" || browser.sessionCookie() == "" {
		t.Fatalf("login answered %+v with session cookie %q", login, browser.sessionCookie())
	}
	if resp, body := browser.do(http.MethodPost, "/api/auth/logout", "", nil); resp.StatusCode != http.StatusForbidden {
		t.Fatalf("a write without the CSRF token answered %d %s", resp.StatusCode, body)
	}
	browser.csrf = login.CSRFToken
	var me sessionAnswer
	browser.call(http.MethodGet, "/api/auth/me", nil, http.StatusOK, &me)
	if me.CSRFToken != login.CSRFToken || me.User.ID != login.User.ID {
		t.Fatalf("me answered %+v, login %+v", me, login)
	}
	browser.call(http.MethodPost, "/api/auth/logout", nil, http.StatusOK, nil)
	if browser.sessionCookie() != "" {
		t.Fatal("logout left the session cookie")
	}
}

func TestStatusProbeAnswersASignedOutBrowserWithoutRefusing(t *testing.T) {
	c, store, _, _ := newTestController(t)
	mkTestUser(t, store, "reader", database.RoleRegular)
	server := newRouteServer(t, c)

	var status struct {
		SetupRequired bool            `json:"setup_required"`
		Authenticated bool            `json:"authenticated"`
		User          json.RawMessage `json:"user"`
		CSRFToken     *string         `json:"csrf_token"`
	}
	server.browser().call(http.MethodGet, "/api/auth/status", nil, http.StatusOK, &status)
	if status.SetupRequired || status.Authenticated || status.User != nil || status.CSRFToken != nil {
		t.Fatalf("signed-out status %+v", status)
	}

	reader := server.signIn("reader")
	reader.call(http.MethodGet, "/api/auth/status", nil, http.StatusOK, &status)
	if !status.Authenticated || status.CSRFToken == nil || *status.CSRFToken != reader.csrf {
		t.Fatalf("signed-in status %+v", status)
	}
}

func TestAnAccountThatMustChangeItsPasswordReachesOnlyItsSessionRoutes(t *testing.T) {
	c, store, _, _ := newTestController(t)
	mkTestUser(t, store, "admin", database.RoleAdmin)
	reader := mkTestUser(t, store, "reader", database.RoleRegular)
	server := newRouteServer(t, c)
	server.signIn("admin").call(http.MethodPost, "/api/users/"+itoa(reader.ID)+"/password", map[string]string{"password": "password1"}, http.StatusOK, nil)

	pending := server.signIn("reader")
	resp, body := pending.do(http.MethodGet, "/api/libraries", "en-US", nil)
	var refusal struct {
		Error string `json:"error"`
	}
	_ = json.Unmarshal(body, &refusal)
	if resp.StatusCode != http.StatusForbidden || refusal.Error != "You must change your initial password before continuing." {
		t.Fatalf("a pending account read the catalogue: %d %s", resp.StatusCode, body)
	}
	var me sessionAnswer
	pending.call(http.MethodGet, "/api/auth/me", nil, http.StatusOK, &me)
	if !me.User.MustChangePassword {
		t.Fatalf("me answered %+v", me)
	}

	var changed sessionAnswer
	pending.call(http.MethodPost, "/api/auth/change-password", map[string]string{"current_password": "password1", "new_password": "password2"}, http.StatusOK, &changed)
	pending.csrf = changed.CSRFToken
	if changed.User.MustChangePassword || changed.CSRFToken == "" {
		t.Fatalf("change password answered %+v", changed)
	}
	pending.call(http.MethodGet, "/api/libraries", nil, http.StatusOK, nil)
}

func TestChangingThePasswordWithAWrongCurrentPasswordIsRefused(t *testing.T) {
	c, store, _, _ := newTestController(t)
	mkTestUser(t, store, "reader", database.RoleRegular)
	reader := newRouteServer(t, c).signIn("reader")

	answer := reader.refused(http.MethodPost, "/api/auth/change-password", map[string]string{"current_password": "wrong-password", "new_password": "password2"}, http.StatusBadRequest, "password_incorrect")

	if answer.ZH != "当前密码不正确。" || answer.EN != "Current password is incorrect." {
		t.Fatalf("password incorrect reads %q / %q", answer.ZH, answer.EN)
	}
}

func TestSetupCreatesTheFirstAdministratorOnceAndSignsItIn(t *testing.T) {
	c, _, _, _ := newTestController(t)
	server := newRouteServer(t, c)
	browser := server.browser()

	var setup struct {
		sessionAnswer
		AccountCommitted bool     `json:"account_committed"`
		Warnings         []string `json:"warnings"`
	}
	browser.call(http.MethodPost, "/api/auth/setup", map[string]string{"username": "owner", "password": "password1"}, http.StatusCreated, &setup)
	if setup.User.Role != "admin" || setup.CSRFToken == "" || !setup.AccountCommitted || setup.Warnings == nil || browser.sessionCookie() == "" {
		t.Fatalf("setup answered %+v", setup)
	}

	answer := server.browser().refused(http.MethodPost, "/api/auth/setup", map[string]string{"username": "intruder", "password": "password1"}, http.StatusConflict, "setup_done")
	if answer.ZH != "站点已完成初始化，无法再次创建首个管理员。" || answer.EN != "The site is already initialized; the first admin cannot be created again." {
		t.Fatalf("setup done reads %q / %q", answer.ZH, answer.EN)
	}
}

// authSessionResponse is how the route tests of every family decode a login.
type authSessionResponse = BrowserSession
