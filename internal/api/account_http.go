package api

import (
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/accounts"
	"yomifolio/internal/database"
)

// mountAccounts serves the administrator's management of site accounts. Accounts are never
// self-registered: an administrator creates one with an initial password, which its owner must
// change on first sign-in. The prefix is administrator-only (isAdminOnlyPath), reads included.
func (c *administrationHTTP) mountAccounts(r chi.Router) {
	jsonRoute(r, http.MethodGet, "/users", http.StatusOK, accountRefusals, c.listUsers)
	jsonBodyRoute(r, http.MethodPost, "/users", http.StatusCreated, accountRefusals, c.createUser)
	jsonBodyRoute(r, http.MethodPatch, "/users/{userId}", http.StatusOK, accountRefusals, c.updateUser)
	jsonBodyRoute(r, http.MethodPost, "/users/{userId}/password", http.StatusOK, accountRefusals, c.resetUserPassword)
	jsonRoute(r, http.MethodDelete, "/users/{userId}", http.StatusOK, accountRefusals, c.deleteUser)
}

// AccountRole is what a site account may do: an administrator does everything, a regular account
// reads and records its own reading.
type AccountRole string

const (
	AccountAdmin   AccountRole = database.RoleAdmin
	AccountRegular AccountRole = database.RoleRegular
)

// Account is a site account as the browser sees it.
type Account struct {
	ID          int64       `json:"id"`
	Username    string      `json:"username"`
	Role        AccountRole `json:"role"`
	DisplayName string      `json:"display_name"`
	// MustChangePassword is set by an administrator-chosen password; until its owner changes it, the
	// account reaches only its session routes.
	MustChangePassword bool      `json:"must_change_password"`
	CreatedAt          time.Time `json:"created_at"`
	UpdatedAt          time.Time `json:"updated_at"`
}

func accountOf(u database.User) Account {
	return Account{ID: u.ID, Username: u.Username, Role: AccountRole(u.Role), DisplayName: u.DisplayName, MustChangePassword: u.MustChangePassword, CreatedAt: u.CreatedAt, UpdatedAt: u.UpdatedAt}
}

// AccountCreateRequest is a new account with its initial password.
type AccountCreateRequest struct {
	Username    string      `json:"username"`
	Password    string      `json:"password"`
	Role        AccountRole `json:"role,omitempty"`
	DisplayName string      `json:"display_name"`
}

// AccountUpdateRequest changes an account's display name and, when given, its role.
type AccountUpdateRequest struct {
	DisplayName string      `json:"display_name"`
	Role        AccountRole `json:"role,omitempty"`
}

// PasswordResetRequest is the password an administrator sets for an account.
type PasswordResetRequest struct {
	Password string `json:"password"`
}

// PasswordReset is an account after an administrator set its password: its sessions are revoked
// and it must change the password on its next sign-in.
type PasswordReset struct {
	Status            string  `json:"status"`
	PasswordCommitted bool    `json:"password_committed"`
	User              Account `json:"user"`
}

// AccountDeleted answers an account's deletion.
type AccountDeleted struct {
	Status string `json:"status"`
}

func (c *administrationHTTP) listUsers(r *http.Request) ([]Account, error) {
	users, err := c.management.List(r.Context(), accounts.Actor{ID: c.currentUserID(r)})
	if err != nil {
		return nil, err
	}
	out := make([]Account, len(users))
	for i, user := range users {
		out[i] = accountOf(user)
	}
	return out, nil
}

func (c *administrationHTTP) createUser(r *http.Request, in AccountCreateRequest) (Account, error) {
	user, err := c.management.Create(r.Context(), accounts.Actor{ID: c.currentUserID(r)}, accounts.CreateInput{Username: in.Username, Password: in.Password, Role: string(in.Role), DisplayName: in.DisplayName})
	if err != nil {
		return Account{}, err
	}
	return accountOf(user), nil
}

func (c *administrationHTTP) updateUser(r *http.Request, in AccountUpdateRequest) (Account, error) {
	id, err := parseID(r, "userId")
	if err != nil {
		return Account{}, err
	}
	user, err := c.management.Update(r.Context(), accounts.Actor{ID: c.currentUserID(r)}, id, accounts.UpdateInput{DisplayName: in.DisplayName, Role: string(in.Role)})
	if err != nil {
		return Account{}, err
	}
	return accountOf(user), nil
}

// resetUserPassword sets an account's password as an administrator and revokes all its sessions.
func (c *administrationHTTP) resetUserPassword(r *http.Request, in PasswordResetRequest) (PasswordReset, error) {
	id, err := parseID(r, "userId")
	if err != nil {
		return PasswordReset{}, err
	}
	out, err := c.passwords.Reset(r.Context(), accounts.Actor{ID: c.currentUserID(r)}, id, in.Password)
	if err != nil {
		return PasswordReset{}, err
	}
	return PasswordReset{Status: "ok", PasswordCommitted: out.Committed, User: accountOf(out.User)}, nil
}

// deleteUser deletes an account; never the acting one, never the last administrator.
func (c *administrationHTTP) deleteUser(r *http.Request) (AccountDeleted, error) {
	id, err := parseID(r, "userId")
	if err != nil {
		return AccountDeleted{}, err
	}
	if err := c.management.Delete(r.Context(), accounts.Actor{ID: c.currentUserID(r)}, id); err != nil {
		return AccountDeleted{}, err
	}
	return AccountDeleted{Status: "ok"}, nil
}

// accountRefusals answers the session and account management routes.
var accountRefusals = refusalTable{
	{err: errLoginRequired, status: http.StatusUnauthorized, code: "login_required", message: "auth.login_required"},
	{err: errInvalidCredentials, status: http.StatusUnauthorized, code: "invalid_credentials", message: "auth.invalid_credentials"},
	{err: errLoginLocked, status: http.StatusTooManyRequests, code: "too_many_attempts", message: "auth.too_many_attempts"},
	{err: accounts.ErrInitialized, status: http.StatusConflict, code: "setup_done", message: "auth.setup_done"},
	{err: accounts.ErrCurrentPassword, status: http.StatusBadRequest, code: "password_incorrect", message: "auth.password_incorrect"},
	{err: accounts.ErrForbidden, status: http.StatusForbidden, code: "admin_required", message: "auth.admin_required"},
	{err: accounts.ErrLastAdmin, status: http.StatusForbidden, code: "last_admin", message: "auth.last_admin"},
	{err: accounts.ErrSelfDelete, status: http.StatusForbidden, code: "cannot_delete_self", message: "auth.cannot_delete_self"},
	{err: accounts.ErrRole, status: http.StatusBadRequest, code: "role_invalid", message: "auth.role_invalid"},
	{err: accounts.ErrUsername, status: http.StatusBadRequest, code: "username_required", message: "auth.username_required"},
	{err: accounts.ErrPassword, status: http.StatusBadRequest, code: "password_too_short", message: "auth.password_too_short"},
	{err: database.ErrUsernameTaken, status: http.StatusConflict, code: "username_taken", message: "auth.username_taken"},
	{err: database.ErrUserNotFound, status: http.StatusNotFound, code: "user_not_found", message: "auth.user_not_found"},
	{status: http.StatusInternalServerError, code: "admin_created_without_session", message: "auth.setup_sign_in", detail: detailOf(func(e *setupWithoutSession) SetupCommitted {
		return SetupCommitted{AccountCommitted: true, Warnings: e.warnings}
	})},
	{status: http.StatusInternalServerError, code: "password_changed_without_session", message: "auth.password_changed_sign_in", detail: detailOf(func(e *passwordChangedWithoutSession) PasswordCommitted {
		return PasswordCommitted{PasswordCommitted: e.committed, LoginRequired: true}
	})},
}

// accountMessages are the texts of the session and account refusals.
var accountMessages = map[string]map[string]string{
	"zh-CN": {
		"auth.invalid_credentials":      "用户名或密码不正确。",
		"auth.too_many_attempts":        "登录尝试过于频繁，请稍后再试。",
		"auth.setup_done":               "站点已完成初始化，无法再次创建首个管理员。",
		"auth.setup_sign_in":            "管理员已创建，但没能自动登录；请用刚设的用户名和密码登录。",
		"auth.password_changed_sign_in": "密码已修改，但没能自动重新登录；请用新密码登录。",
		"auth.username_required":        "用户名不能为空。",
		"auth.username_taken":           "该用户名已被占用。",
		"auth.password_too_short":       "密码至少需要 8 个字符。",
		"auth.password_incorrect":       "当前密码不正确。",
		"auth.role_invalid":             "角色无效。",
		"auth.last_admin":               "不能删除或降级最后一个管理员。",
		"auth.user_not_found":           "账户不存在。",
		"auth.cannot_delete_self":       "不能删除当前登录的账户。",
	},
	"en-US": {
		"auth.invalid_credentials":      "Incorrect username or password.",
		"auth.too_many_attempts":        "Too many login attempts — please try again later.",
		"auth.setup_done":               "The site is already initialized; the first admin cannot be created again.",
		"auth.setup_sign_in":            "The administrator was created but could not be signed in; sign in with the username and password you just set.",
		"auth.password_changed_sign_in": "The password was changed but you could not be signed in again; sign in with the new password.",
		"auth.username_required":        "Username cannot be empty.",
		"auth.username_taken":           "That username is already taken.",
		"auth.password_too_short":       "Password must be at least 8 characters.",
		"auth.password_incorrect":       "Current password is incorrect.",
		"auth.role_invalid":             "Invalid role.",
		"auth.last_admin":               "Cannot delete or demote the last administrator.",
		"auth.user_not_found":           "User not found.",
		"auth.cannot_delete_self":       "You cannot delete the account you are signed in with.",
	},
}
