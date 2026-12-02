// 设置页的 MCP 管理：凭据的签发、收窄与吊销，以及元数据操作记录、撤销与撤销材料清理，经类型化路由
// 登记。/mcp 协议端点是 newMCPHandler，不经 adapter。

package api

import (
	"math"
	"net/http"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/application/delegated"
	"yomifolio/internal/application/enrichment"
)

// mountMCPAdministration serves the settings page's MCP credentials and metadata operation history.
// Every path is administrator-only (isAdminOnlyPath) and no answer is cached: a credential is answered
// once with its secret, and the history carries undo material.
func (c *administrationHTTP) mountMCPAdministration(r chi.Router) {
	r.Group(func(r chi.Router) {
		r.Use(noStore)
		credentials := credentialRefusals
		jsonRoute(r, http.MethodGet, "/mcp/credentials", http.StatusOK, credentials, c.listMCPCredentials)
		jsonBodyRoute(r, http.MethodPost, "/mcp/credentials", http.StatusCreated, credentials, c.issueMCPCredential, knownFieldsOnly, bodyLimit(16<<10))
		jsonBodyRoute(r, http.MethodPatch, "/mcp/credentials/{credentialId}", http.StatusOK, credentials, c.narrowMCPCredential, knownFieldsOnly, bodyLimit(16<<10))
		jsonRoute(r, http.MethodDelete, "/mcp/credentials/{credentialId}", http.StatusOK, credentials, c.revokeMCPCredential)

		operations := metadataOperationRefusals
		jsonRoute(r, http.MethodGet, "/mcp/operations", http.StatusOK, operations, c.listMetadataOperations)
		jsonRoute(r, http.MethodGet, "/mcp/operations/{operationId}", http.StatusOK, operations, c.getMetadataOperation)
		jsonBodyRoute(r, http.MethodPost, "/mcp/operations/{operationId}/undo", http.StatusOK, operations, c.undoMetadataOperation, knownFieldsOnly, bodyLimit(1024))
		jsonBodyRoute(r, http.MethodPost, "/mcp/operations/{operationId}/cleanup", http.StatusOK, operations, c.cleanupMetadataOperation, knownFieldsOnly, bodyLimit(1024))
		jsonRoute(r, http.MethodGet, "/mcp/cleanups/{cleanupId}", http.StatusOK, operations, c.inspectMetadataCleanup)
	})
}

// CredentialRevoked is what revoking a credential answers: it no longer authenticates.
type CredentialRevoked struct {
	Revoked bool `json:"revoked"`
}

func (c *administrationHTTP) listMCPCredentials(r *http.Request) ([]delegated.Credential, error) {
	return c.delegated.List(r.Context(), c.currentUserID(r))
}

// issueMCPCredential creates a credential and answers its secret, the only time it is shown.
func (c *administrationHTTP) issueMCPCredential(r *http.Request, in delegated.Restrictions) (delegated.IssuedCredential, error) {
	return c.delegated.Issue(r.Context(), c.currentUserID(r), in)
}

func (c *administrationHTTP) narrowMCPCredential(r *http.Request, in delegated.Restrictions) (delegated.Credential, error) {
	return c.delegated.Narrow(r.Context(), c.currentUserID(r), chi.URLParam(r, "credentialId"), in)
}

func (c *administrationHTTP) revokeMCPCredential(r *http.Request) (CredentialRevoked, error) {
	if err := c.delegated.Revoke(r.Context(), c.currentUserID(r), chi.URLParam(r, "credentialId")); err != nil {
		return CredentialRevoked{}, err
	}
	return CredentialRevoked{Revoked: true}, nil
}

// operationActor is the web administrator acting on the operation history, as the history attributes it.
func (c *administrationHTTP) operationActor(r *http.Request) delegated.Subject {
	return delegated.Subject{UserID: c.currentUserID(r)}
}

// listMetadataOperations pages the operation history newest first, limit (1 to
// enrichment.MaxPage, 20 when left out) at a time; series_id narrows it to one series and before
// continues from a page's next_before.
func (c *administrationHTTP) listMetadataOperations(r *http.Request) (enrichment.Page, error) {
	series, err := parseQueryInt(r, "series_id", int64(0), 1, math.MaxInt64)
	if err != nil {
		return enrichment.Page{}, err
	}
	before, err := parseQueryInt(r, "before", int64(0), 1, math.MaxInt64)
	if err != nil {
		return enrichment.Page{}, err
	}
	limit, err := parseQueryInt(r, "limit", 20, 1, enrichment.MaxPage)
	if err != nil {
		return enrichment.Page{}, err
	}
	return c.enrichment.List(r.Context(), c.operationActor(r), series, before, limit)
}

func (c *administrationHTTP) getMetadataOperation(r *http.Request) (enrichment.Operation, error) {
	return c.enrichment.Get(r.Context(), c.operationActor(r), chi.URLParam(r, "operationId"))
}

// undoMetadataOperation reverses the operation the path names; the body's request_key makes a retry
// replay the first answer.
func (c *administrationHTTP) undoMetadataOperation(r *http.Request, in enrichment.UndoInput) (enrichment.Operation, error) {
	in.OperationID = chi.URLParam(r, "operationId")
	return c.enrichment.Undo(r.Context(), c.operationActor(r), in)
}

// cleanupMetadataOperation discards the undo material of the operation the path names; the body's
// request_key makes a retry resume or replay it.
func (c *administrationHTTP) cleanupMetadataOperation(r *http.Request, in enrichment.CleanupInput) (enrichment.CleanupResult, error) {
	in.OperationID = chi.URLParam(r, "operationId")
	return c.enrichment.Cleanup(r.Context(), c.operationActor(r), in)
}

func (c *administrationHTTP) inspectMetadataCleanup(r *http.Request) (enrichment.CleanupResult, error) {
	return c.enrichment.InspectCleanup(r.Context(), c.operationActor(r), chi.URLParam(r, "cleanupId"))
}

// credentialRefusals answers credential management. A credential the administrator cannot reach
// reads the same whether it is missing or the account may not manage credentials.
var credentialRefusals = refusalTable{
	{err: delegated.ErrDenied, status: http.StatusForbidden, code: "credential_denied", message: "mcp.credential_denied"},
	{err: delegated.ErrInvalid, status: http.StatusBadRequest, code: "credential_invalid", message: "mcp.credential_invalid"},
}

// metadataOperationRefusals answers the operation history, its undo and its cleanup. An operation the
// administrator cannot reach reads the same whether it is missing or out of reach.
var metadataOperationRefusals = refusalTable{
	{err: delegated.ErrDenied, status: http.StatusForbidden, code: "metadata_operation_denied", message: "mcp.operation_denied"},
	{err: delegated.ErrInvalid, status: http.StatusBadRequest, code: "metadata_operation_invalid", message: "mcp.operation_invalid"},
}

// mcpAdministrationMessages are the texts of the MCP management refusals.
var mcpAdministrationMessages = map[string]map[string]string{
	"zh-CN": {
		"mcp.credential_denied":  "找不到这张凭据，或当前账号无权管理凭据。",
		"mcp.credential_invalid": "凭据设置无效：名称必填且不超过 100 个字符，账号与资料库必须存在；收窄只能去掉资料库或能力，不能新增，也不能改账号或名称。",
		"mcp.operation_denied":   "找不到这条操作记录，或当前账号无权查看或处理它。",
		"mcp.operation_invalid":  "这次请求无法处理：请求键无效，或已用于别的操作。",
	},
	"en-US": {
		"mcp.credential_denied":  "The credential was not found, or this account may not manage credentials.",
		"mcp.credential_invalid": "Invalid credential settings: a name of up to 100 characters is required and the account and libraries must exist; narrowing may only remove libraries or capabilities, never add them or change the account or name.",
		"mcp.operation_denied":   "The operation was not found, or this account may not view or act on it.",
		"mcp.operation_invalid":  "The request cannot be handled: the request key is invalid or already used for another operation.",
	},
}
