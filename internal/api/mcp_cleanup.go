package api

import (
	"context"
	"encoding/json"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"yomifolio/internal/application/delegated"
	"yomifolio/internal/application/enrichment"
)

func registerMCPCleanup(server *mcp.Server, service *enrichment.Service, subject delegated.Subject, transportCtx context.Context) {
	mcp.AddTool(server, &mcp.Tool{Name: "library_start_metadata_cleanup", Description: `Accept 1..20 operation_id/request_key pairs in one library for asynchronous snapshot cleanup; returns a run. Not batch atomic; disconnect does not cancel. Read each item later with library_get_metadata_cleanup. Example: {"library_id":1,"operations":[{"operation_id":"op-123","request_key":"clean-op-123"}]}`, Annotations: &mcp.ToolAnnotations{}}, func(ctx context.Context, _ *mcp.CallToolRequest, in enrichment.CleanupBatchInput) (*mcp.CallToolResult, delegated.Run, error) {
		out, err := service.StartCleanup(ctx, subject, in)
		return nil, out, publicMCPToolError(err, "invalid cleanup batch", "cleanup unavailable")
	})
	type key struct {
		RequestKey string `json:"request_key"`
	}
	mcp.AddTool(server, &mcp.Tool{Name: "library_get_metadata_cleanup", Description: `Read this credential's durable cleanup result by request_key. Unprocessed keys have no receipt. pending: undo already lost, file reclamation incomplete. partial: durable file failure. Example: {"request_key":"clean-op-123"}`, Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true, IdempotentHint: true}}, func(ctx context.Context, _ *mcp.CallToolRequest, in key) (*mcp.CallToolResult, enrichment.CleanupResult, error) {
		out, err := service.GetCleanup(ctx, subject, in.RequestKey)
		return nil, out, publicMCPToolError(err, "invalid cleanup key", "cleanup unavailable")
	})

	mcp.AddTool(server, &mcp.Tool{Name: "library_cleanup_metadata_operation", Description: `Permanently discard one operation's rollback snapshots; undo becomes unavailable. Needs the cleanup capability. Never deletes collection files or current covers. Same request_key replays the durable result. Example: {"operation_id":"op-123","request_key":"clean-op-123"}`, Annotations: &mcp.ToolAnnotations{IdempotentHint: true}}, func(ctx context.Context, _ *mcp.CallToolRequest, in enrichment.CleanupInput) (*mcp.CallToolResult, enrichment.CleanupResult, error) {
		ctx, cancel := imageRequestContext(ctx, transportCtx)
		defer cancel()
		out, err := service.Cleanup(ctx, subject, in)
		return nil, out, publicMCPToolError(err, "invalid cleanup request or reused key", "cleanup unavailable")
	})
}
func (c *administrationHTTP) cleanupMetadataOperation(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	user, _ := userFromContext(r.Context())
	var in enrichment.CleanupInput
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&in); err != nil {
		jsonError(w, 400, "Invalid cleanup request")
		return
	}
	in.OperationID = chi.URLParam(r, "operationId")
	out, err := c.enrichment.Cleanup(r.Context(), delegated.Subject{UserID: user.ID}, in)
	if err != nil {
		credentialError(w, err)
		return
	}
	jsonResponse(w, 200, out)
}

func (c *administrationHTTP) inspectMetadataCleanup(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	user, _ := userFromContext(r.Context())
	out, err := c.enrichment.InspectCleanup(r.Context(), delegated.Subject{UserID: user.ID}, chi.URLParam(r, "cleanupId"))
	if err != nil {
		credentialError(w, err)
		return
	}
	jsonResponse(w, 200, out)
}
