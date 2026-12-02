package api

import (
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/accounts"
)

// mountSession serves the browser session: the status probe, the first administrator's setup, login,
// logout, the signed-in account and its own password change. authGate lets status, setup and login
// through without a session (isPublicAuthPath); an account that must change its password reaches
// only these routes (isPasswordChangeAllowedPath).
func (c *administrationHTTP) mountSession(r chi.Router) {
	jsonRoute(r, http.MethodGet, "/auth/status", http.StatusOK, accountRefusals, c.authStatus)
	jsonBodyRoute(r, http.MethodPost, "/auth/setup", http.StatusCreated, accountRefusals, c.setupAdmin)
	jsonBodyRoute(r, http.MethodPost, "/auth/login", http.StatusOK, accountRefusals, c.login)
	jsonRoute(r, http.MethodPost, "/auth/logout", http.StatusOK, accountRefusals, c.logout)
	jsonRoute(r, http.MethodGet, "/auth/me", http.StatusOK, accountRefusals, c.authMe)
	jsonBodyRoute(r, http.MethodPost, "/auth/change-password", http.StatusOK, accountRefusals, c.changePassword)
}

// AuthStatus is what the status probe answers: whether the site still waits for its first
// administrator, and the signed-in account when the request carries a live session.
type AuthStatus struct {
	SetupRequired bool     `json:"setup_required"`
	Authenticated bool     `json:"authenticated"`
	User          *Account `json:"user,omitempty"`
	CSRFToken     string   `json:"csrf_token,omitempty"`
	sessionCookies
}

// BrowserSession is the signed-in account and the CSRF token its session's writes send.
type BrowserSession struct {
	User      Account `json:"user"`
	CSRFToken string  `json:"csrf_token"`
	sessionCookies
}

// SetupSession is the first administrator, signed in. Warnings name the steps that could not claim
// the data kept from before accounts existed.
type SetupSession struct {
	User             Account  `json:"user"`
	CSRFToken        string   `json:"csrf_token"`
	AccountCommitted bool     `json:"account_committed"`
	Warnings         []string `json:"warnings"`
	sessionCookies
}

// PasswordChanged is the account after its own password change, signed in again under a new session.
type PasswordChanged struct {
	Status            string  `json:"status"`
	CSRFToken         string  `json:"csrf_token"`
	User              Account `json:"user"`
	PasswordCommitted bool    `json:"password_committed"`
	sessionCookies
}

// SignedOut answers a logout.
type SignedOut struct {
	Status string `json:"status"`
	sessionCookies
}

// SetupRequest names the first administrator.
type SetupRequest struct {
	Username    string `json:"username"`
	Password    string `json:"password"`
	DisplayName string `json:"display_name"`
}

// LoginRequest is a site account's credentials.
type LoginRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

// PasswordChangeRequest is the signed-in account's current password and the one replacing it.
type PasswordChangeRequest struct {
	CurrentPassword string `json:"current_password"`
	NewPassword     string `json:"new_password"`
}

var (
	// errLoginRequired is a request that needs a signed-in account and carries none.
	errLoginRequired = errors.New("login required")
	// errCSRFInvalid is a write whose X-CSRF-Token is not its session's.
	errCSRFInvalid = errors.New("csrf token invalid")
	// errAdminRequired is a request only an administrator may make.
	errAdminRequired = errors.New("administrator required")
	// errPasswordChangeRequired is a request from an account that must change its initial password
	// first.
	errPasswordChangeRequired = errors.New("password change required")
	// errInvalidCredentials is a login whose username and password match no account.
	errInvalidCredentials = errors.New("invalid credentials")
	// errLoginLocked is a login refused because too many failed ones came from its address or for
	// its username; it reaches the adapter as a loginLockout.
	errLoginLocked = errors.New("too many login attempts")
)

// loginLockout is a locked-out login and how long it waits, told as Retry-After.
type loginLockout struct{ wait time.Duration }

func (e loginLockout) Error() string { return errLoginLocked.Error() }
func (e loginLockout) Unwrap() error { return errLoginLocked }
func (e loginLockout) setHeaders(h http.Header) {
	h.Set("Retry-After", strconv.Itoa(retryAfterSeconds(e.wait)))
}

// setupWithoutSession is a first administrator created whose session could not start: the account
// stands, and the browser signs in to continue.
type setupWithoutSession struct {
	warnings []string
	err      error
}

func (e *setupWithoutSession) Error() string {
	return "administrator created without a session: " + e.err.Error()
}

// SetupCommitted details setupWithoutSession: the administrator exists, with the claim warnings.
type SetupCommitted struct {
	AccountCommitted bool     `json:"account_committed"`
	Warnings         []string `json:"warnings"`
}

// passwordChangedWithoutSession is an own password change committed whose replacement session could
// not start: the old sessions are gone, so the answer clears the cookie and the browser signs in.
type passwordChangedWithoutSession struct {
	committed bool
	err       error
	sessionCookies
}

func (e *passwordChangedWithoutSession) Error() string {
	return "password changed without a session: " + e.err.Error()
}

// PasswordCommitted details passwordChangedWithoutSession: the new password stands and the account
// signs in with it.
type PasswordCommitted struct {
	PasswordCommitted bool `json:"password_committed"`
	LoginRequired     bool `json:"login_required"`
}

// authStatus reports whether the site waits for its first administrator and who is signed in. A
// legacy cookie is renamed; one naming no live session is cleared, and the probe answers signed out.
func (c *administrationHTTP) authStatus(r *http.Request) (AuthStatus, error) {
	ctx := r.Context()
	count, err := c.store.CountUsers(ctx)
	if err != nil {
		return AuthStatus{}, err
	}
	status := AuthStatus{SetupRequired: count == 0}
	if cookie, e := requestSessionCookie(r); e == nil && cookie.Value != "" {
		if sess, user, err := c.store.GetSessionWithUser(ctx, hashSessionID(cookie.Value), time.Now()); err == nil {
			account := accountOf(user)
			status.Authenticated, status.User, status.CSRFToken = true, &account, sess.CSRFToken
			if cookie.Name == legacySessionCookieName {
				status.sessionCookies = c.renamedSessionCookies(r, cookie.Value, sess.ExpiresAt)
			}
		} else {
			status.sessionCookies = c.endedSessionCookies(r)
		}
	}
	return status, nil
}

// setupAdmin creates the first administrator and signs it in.
func (c *administrationHTTP) setupAdmin(r *http.Request, in SetupRequest) (SetupSession, error) {
	ctx := r.Context()
	result, err := c.initialization.Setup(ctx, accounts.SetupInput{Username: in.Username, Password: in.Password, DisplayName: in.DisplayName})
	if err != nil {
		return SetupSession{}, err
	}
	user := result.User
	c.auth.markUsersExist()
	warnings := make([]string, 0, len(result.Warnings))
	for _, warning := range result.Warnings {
		warnings = append(warnings, warning.Step)
		slog.WarnContext(ctx, "First admin legacy claim failed", "user_id", user.ID, "step", warning.Step, "error", warning.Err)
	}
	csrf, cookies, err := c.startSession(ctx, r, user.ID)
	if err != nil {
		slog.ErrorContext(ctx, "First admin session failed", "user_id", user.ID, "error", err)
		return SetupSession{}, &setupWithoutSession{warnings: warnings, err: err}
	}
	return SetupSession{User: accountOf(user), CSRFToken: csrf, AccountCommitted: true, Warnings: warnings, sessionCookies: cookies}, nil
}

// login signs a site account in, behind failed-attempt limits per address and per username.
//
// 成功时把 IP 桶也清零，与协议侧（requireBasicAuth）刻意不同，这里不照抄它那三格：
//   - 口令猜测由用户名桶（5 次 / 15 分钟，跨 IP 生效）封住，清 IP 桶动不了它；
//   - 剩下的只是「持有效账号者轮换用户名烧 bcrypt」这条 CPU-DoS，而**成功登录本身不限流、
//     每次也跑一遍 bcrypt**，同一个人直接反复登录就能无上限地烧，绕这一圈换不来更多算力；
//   - 反过来，照协议侧加一格「成功永不清零的 IP 闸门」必须把阈值抬到很高才不误伤——网页登录
//     是用户改回口令的唯一入口，一个出口 IP 后面几个人接连打错就把所有人锁在门外，
//     而抬高阈值恰恰放宽了当下这条 5 次 / 15 分钟的单 IP 撒网防护。
//
// 结论：现状是有意为之。要动它得先给成功登录也套上限流，那是另一件事。
func (c *administrationHTTP) login(r *http.Request, in LoginRequest) (BrowserSession, error) {
	ctx := r.Context()
	ipKey := "ip:" + c.clientIP(r)
	if d, locked := c.auth.loginLimiter.retryAfter(ipKey); locked {
		return BrowserSession{}, loginLockout{wait: d}
	}
	// 失败计数按**精确**用户名分桶，与账户身份同一把尺子（users.username 按字节判重）。
	// 桶键折叠大小写会把两个独立账户算作一个：对着其中一个连续失败，另一个跟着被锁在门外。
	userKey := "user:" + in.Username
	if d, locked := c.auth.loginLimiter.retryAfter(userKey); locked {
		return BrowserSession{}, loginLockout{wait: d}
	}
	user, ok := c.authenticateUser(ctx, in.Username, in.Password)
	if !ok {
		// 同时对来源 IP 与目标用户名计失败：前者挡单机横扫多账户，后者挡分布式打单账户。
		c.auth.loginLimiter.recordFailure(ipKey)
		c.auth.loginLimiter.recordFailure(userKey)
		return BrowserSession{}, errInvalidCredentials
	}
	c.auth.loginLimiter.recordSuccess(ipKey)
	c.auth.loginLimiter.recordSuccess(userKey)
	csrf, cookies, err := c.startSession(ctx, r, user.ID)
	if err != nil {
		return BrowserSession{}, err
	}
	return BrowserSession{User: accountOf(user), CSRFToken: csrf, sessionCookies: cookies}, nil
}

// logout revokes the sessions the request presents, under both cookie names, and clears both cookies.
func (c *administrationHTTP) logout(r *http.Request) (SignedOut, error) {
	// Revoke both presented tokens: clearing the new cookie must not resurrect an old login.
	for _, cookie := range r.Cookies() {
		if cookie.Name == sessionCookieName || cookie.Name == legacySessionCookieName {
			_ = c.store.DeleteSession(r.Context(), hashSessionID(cookie.Value))
		}
	}
	if sess, ok := sessionFromContext(r.Context()); ok {
		_ = c.store.DeleteSession(r.Context(), sess.ID)
	}
	return SignedOut{Status: "ok", sessionCookies: c.endedSessionCookies(r)}, nil
}

// authMe answers the signed-in account with its session's CSRF token.
func (c *administrationHTTP) authMe(r *http.Request) (BrowserSession, error) {
	user, ok := userFromContext(r.Context())
	if !ok {
		return BrowserSession{}, errLoginRequired
	}
	sess, _ := sessionFromContext(r.Context())
	return BrowserSession{User: accountOf(user), CSRFToken: sess.CSRFToken}, nil
}

// changePassword changes the signed-in account's own password once its current one checks out,
// revokes every session of the account and signs it in again.
func (c *administrationHTTP) changePassword(r *http.Request, in PasswordChangeRequest) (PasswordChanged, error) {
	ctx := r.Context()
	user, ok := userFromContext(ctx)
	if !ok {
		return PasswordChanged{}, errLoginRequired
	}
	out, err := c.passwords.Change(ctx, accounts.Actor{ID: user.ID}, accounts.ChangePasswordInput{CurrentPassword: in.CurrentPassword, NewPassword: in.NewPassword})
	if err != nil {
		return PasswordChanged{}, err
	}
	csrf, cookies, err := c.startSession(ctx, r, user.ID)
	if err != nil {
		slog.ErrorContext(ctx, "Session after password change failed", "user_id", user.ID, "error", err)
		return PasswordChanged{}, &passwordChangedWithoutSession{committed: out.Committed, err: err, sessionCookies: c.endedSessionCookies(r)}
	}
	return PasswordChanged{Status: "ok", CSRFToken: csrf, User: accountOf(out.User), PasswordCommitted: out.Committed, sessionCookies: cookies}, nil
}

// retryAfterSeconds is wait as Retry-After seconds: rounded up, at least one.
func retryAfterSeconds(wait time.Duration) int {
	secs := int(wait / time.Second)
	if wait%time.Second != 0 {
		secs++
	}
	return max(secs, 1)
}
