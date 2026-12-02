// What the session and account routes answer on success: the status code says it succeeded, so the
// body carries only what the page uses, never a "status": "ok" beside it.

package api

import (
	"fmt"
	"net/http"
	"testing"

	"yomifolio/internal/database"
)

func TestSessionAndAccountAnswersCarryNoStatus(t *testing.T) {
	c, store, _, _ := newTestController(t)
	mkTestUser(t, store, "admin", database.RoleAdmin)
	reader := mkTestUser(t, store, "reader", database.RoleRegular)
	doomed := mkTestUser(t, store, "doomed", database.RoleRegular)
	server := newRouteServer(t, c)
	admin := server.signIn("admin")

	var reset map[string]any
	admin.call(http.MethodPost, fmt.Sprintf("/api/users/%d/password", reader.ID), map[string]string{"password": "password9"}, http.StatusOK, &reset)
	assertKeys(t, "password reset", reset, "password_committed", "user")

	var deleted map[string]any
	admin.call(http.MethodDelete, fmt.Sprintf("/api/users/%d", doomed.ID), nil, http.StatusOK, &deleted)
	assertKeys(t, "account deletion", deleted)

	var changed map[string]any
	admin.call(http.MethodPost, "/api/auth/change-password", map[string]string{"current_password": "password1", "new_password": "password2"}, http.StatusOK, &changed)
	assertKeys(t, "password change", changed, "user", "csrf_token", "password_committed")
	admin.csrf, _ = changed["csrf_token"].(string)

	var signedOut map[string]any
	admin.call(http.MethodPost, "/api/auth/logout", nil, http.StatusOK, &signedOut)
	assertKeys(t, "logout", signedOut)
}
