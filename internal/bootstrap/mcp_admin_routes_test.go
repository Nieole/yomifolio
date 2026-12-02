package bootstrap_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"yomifolio/internal/database"
)

// TestMCPCredentialManagementAnswersViewsAndRefusals walks the settings page's credential manager
// through the production route table: issuing creates a credential, and what the page may not do is
// refused by code in the interface language, never cached.
func TestMCPCredentialManagementAnswersViewsAndRefusals(t *testing.T) {
	store, cfg := fixture(t)
	web := openIdentificationWeb(t, store, cfg)
	defer web.process.Close()
	web.setupAdmin()
	lib, err := store.CreateLibrary(context.Background(), database.CreateLibraryParams{Name: "Shelf", Path: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}

	issued := web.raw("POST", "/api/mcp/credentials", fmt.Sprintf(`{"user_id":1,"name":"agent","library_ids":[%d],"capabilities":["read","cleanup"]}`, lib.ID))
	if issued.Code != http.StatusCreated || issued.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("issue: %d %q %s", issued.Code, issued.Header().Get("Cache-Control"), issued.Body)
	}
	var credential struct {
		ID           string   `json:"id"`
		Token        string   `json:"token"`
		LibraryIDs   []int64  `json:"library_ids"`
		Capabilities []string `json:"capabilities"`
	}
	if err := json.Unmarshal(issued.Body.Bytes(), &credential); err != nil || credential.ID == "" || !strings.HasPrefix(credential.Token, "ymcp_") {
		t.Fatalf("issued %s", issued.Body)
	}
	listed := web.raw("GET", "/api/mcp/credentials", "")
	if listed.Code != http.StatusOK || listed.Header().Get("Cache-Control") != "no-store" || strings.Contains(listed.Body.String(), credential.Token) || !strings.Contains(listed.Body.String(), credential.ID) {
		t.Fatalf("list: %d %s", listed.Code, listed.Body)
	}

	const invalidZH = "凭据设置无效：名称必填且不超过 100 个字符，账号与资料库必须存在；收窄只能去掉资料库或能力，不能新增，也不能改账号或名称。"
	const invalidEN = "Invalid credential settings: a name of up to 100 characters is required and the account and libraries must exist; narrowing may only remove libraries or capabilities, never add them or change the account or name."
	zh, en := web.refused("POST", "/api/mcp/credentials", `{"user_id":99999,"name":"ghost","library_ids":[],"capabilities":["read"]}`, http.StatusBadRequest, "credential_invalid")
	wantMessages(t, zh, en, invalidZH, invalidEN)
	zh, en = web.refused("PATCH", "/api/mcp/credentials/"+credential.ID, `{"user_id":1,"name":"agent","library_ids":[],"capabilities":["read","metadata_write"]}`, http.StatusBadRequest, "credential_invalid")
	wantMessages(t, zh, en, invalidZH, invalidEN)

	const deniedZH = "找不到这张凭据，或当前账号无权管理凭据。"
	const deniedEN = "The credential was not found, or this account may not manage credentials."
	zh, en = web.refused("PATCH", "/api/mcp/credentials/unknown", `{"user_id":1,"name":"agent","library_ids":[],"capabilities":[]}`, http.StatusForbidden, "credential_denied")
	wantMessages(t, zh, en, deniedZH, deniedEN)
	zh, en = web.refused("DELETE", "/api/mcp/credentials/unknown", "", http.StatusForbidden, "credential_denied")
	wantMessages(t, zh, en, deniedZH, deniedEN)

	// A misspelt restriction must not issue a credential that silently lacks it.
	web.refused("POST", "/api/mcp/credentials", `{"user_id":1,"name":"agent","library_ids":[],"capabilites":["read"]}`, http.StatusBadRequest, "invalid_body")
	web.refused("POST", "/api/mcp/credentials", `{"user_id":1,"name":"`+strings.Repeat("a", 17<<10)+`","library_ids":[],"capabilities":[]}`, http.StatusBadRequest, "invalid_body")

	narrowed := web.raw("PATCH", "/api/mcp/credentials/"+credential.ID, fmt.Sprintf(`{"user_id":1,"name":"agent","library_ids":[%d],"capabilities":["read"]}`, lib.ID))
	if narrowed.Code != http.StatusOK || !strings.Contains(narrowed.Body.String(), `"capabilities":["read"]`) || strings.Contains(narrowed.Body.String(), "token") {
		t.Fatalf("narrow: %d %s", narrowed.Code, narrowed.Body)
	}
	revoked := web.raw("DELETE", "/api/mcp/credentials/"+credential.ID, "")
	if revoked.Code != http.StatusOK || strings.TrimSpace(revoked.Body.String()) != `{"revoked":true}` || revoked.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("revoke: %d %s", revoked.Code, revoked.Body)
	}
}

// TestMetadataOperationHistoryAnswersViewsAndRefusals reads the settings page's operation history
// through the production route table, and the refusals of what it cannot find or read.
func TestMetadataOperationHistoryAnswersViewsAndRefusals(t *testing.T) {
	store, cfg := fixture(t)
	web := openIdentificationWeb(t, store, cfg)
	defer web.process.Close()
	web.setupAdmin()

	page := web.raw("GET", "/api/mcp/operations", "")
	if page.Code != http.StatusOK || page.Header().Get("Cache-Control") != "no-store" || strings.TrimSpace(page.Body.String()) != `{"operations":[]}` {
		t.Fatalf("empty history: %d %q %s", page.Code, page.Header().Get("Cache-Control"), page.Body)
	}

	web.refused("GET", "/api/mcp/operations?limit=many", "", http.StatusBadRequest, "invalid_query")
	const invalidZH = "这次请求无法处理：分页参数超出范围，或请求键无效、已用于别的操作。"
	const invalidEN = "The request cannot be handled: the page parameters are out of range, or the request key is invalid or already used for another operation."
	zh, en := web.refused("GET", "/api/mcp/operations?limit=51", "", http.StatusBadRequest, "metadata_operation_invalid")
	wantMessages(t, zh, en, invalidZH, invalidEN)
	zh, en = web.refused("POST", "/api/mcp/operations/unknown/undo", `{"request_key":""}`, http.StatusBadRequest, "metadata_operation_invalid")
	wantMessages(t, zh, en, invalidZH, invalidEN)

	const deniedZH = "找不到这条操作记录，或当前账号无权查看或处理它。"
	const deniedEN = "The operation was not found, or this account may not view or act on it."
	for _, request := range []struct{ method, path, body string }{
		{"GET", "/api/mcp/operations/unknown", ""},
		{"POST", "/api/mcp/operations/unknown/undo", `{"request_key":"undo-1"}`},
		{"POST", "/api/mcp/operations/unknown/cleanup", `{"request_key":"clean-1"}`},
		{"GET", "/api/mcp/cleanups/unknown", ""},
	} {
		zh, en := web.refused(request.method, request.path, request.body, http.StatusForbidden, "metadata_operation_denied")
		wantMessages(t, zh, en, deniedZH, deniedEN)
	}

	web.refused("POST", "/api/mcp/operations/unknown/undo", `{"request_key":"undo-1","force":true}`, http.StatusBadRequest, "invalid_body")
	web.refused("POST", "/api/mcp/operations/unknown/cleanup", `{"request_key":"`+strings.Repeat("k", 2<<10)+`"}`, http.StatusBadRequest, "invalid_body")
}
