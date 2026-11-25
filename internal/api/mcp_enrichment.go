package api

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"yomifolio/internal/application/delegated"
	"yomifolio/internal/application/enrichment"
)

func registerMCPEnrichment(server *mcp.Server, service *enrichment.Service, subject delegated.Subject, transportCtx context.Context) {
	type lookup struct {
		OperationID string `json:"operation_id"`
	}
	type list struct {
		SeriesID int64 `json:"series_id"`
		Before   int64 `json:"before,omitempty"`
		Limit    int   `json:"limit,omitempty"`
	}
	read := &mcp.ToolAnnotations{ReadOnlyHint: true, IdempotentHint: true}
	write := &mcp.ToolAnnotations{IdempotentHint: true}
	mcp.AddTool(server, &mcp.Tool{Name: "library_get_metadata_operation", Description: `Read one persistent enrichment receipt and its undo status. Cleaned receipts keep minimal audit and report undo_unavailable=true. Not latest field provenance. Example: {"operation_id":"op-123"}`, Annotations: read}, func(ctx context.Context, _ *mcp.CallToolRequest, in lookup) (*mcp.CallToolResult, enrichment.Operation, error) {
		out, err := service.Get(ctx, subject, in.OperationID)
		return nil, out, publicMCPToolError(err, "invalid operation", "metadata operation unavailable")
	})
	mcp.AddTool(server, &mcp.Tool{Name: "library_list_metadata_operations", Description: `List receipts for one authorized series, newest sequence first. limit 1..50 (default 20); pass next_before as before for the next page. Example: {"series_id":12,"limit":20}`, Annotations: read}, func(ctx context.Context, _ *mcp.CallToolRequest, in list) (*mcp.CallToolResult, enrichment.Page, error) {
		out, err := service.List(ctx, subject, in.SeriesID, in.Before, in.Limit)
		return nil, out, publicMCPToolError(err, "invalid operation page", "metadata operations unavailable")
	})
	mcp.AddTool(server, &mcp.Tool{Name: "library_add_series_relation", Description: `Add ONE franchise relation source->target; both series authorized. Types: sequel prequel spinoff side_story parent_story adaptation remake same_universe alternative_version alternate_story crossover one_shot anthology doujinshi. Existing pairs stay. Undo: library_undo_metadata_operation. Example: {"request_key":"r1","source_series_id":1,"target_series_id":2,"relation_type":"sequel","reason":"v2"}`, Annotations: write}, func(ctx context.Context, _ *mcp.CallToolRequest, in enrichment.RelationInput) (*mcp.CallToolResult, enrichment.Operation, error) {
		out, err := service.AddRelation(ctx, subject, in)
		return nil, out, publicMCPToolError(err, "invalid relation request or reused key", "relation operation unavailable")
	})
	mcp.AddTool(server, &mcp.Tool{Name: "library_correct_series_authors", Description: `Swap author credits on ONE series; shared records kept. expected_authors=current.authors (library_get_series) holding each from; to is credited by the identified entry. Stale/lock: conflict. Undoable. Example: {"request_key":"a1","series_id":12,"expected_authors":[{"name":"A","role":"Artist"}],"corrections":[{"from":{"name":"A","role":"Artist"},"to":{"name":"B","role":"Writer"},"reason":"alias"}]}`, Annotations: write}, func(ctx context.Context, _ *mcp.CallToolRequest, in enrichment.AuthorsInput) (*mcp.CallToolResult, enrichment.Operation, error) {
		out, err := service.CorrectAuthors(ctx, subject, in)
		return nil, out, publicMCPToolError(err, "invalid author correction, uncredited replacement or reused key", "metadata operation unavailable")
	})
	mcp.AddTool(server, &mcp.Tool{Name: "library_improve_series_cover", Description: `Replace ONE series' unlocked archive-generated cover with a compared page of its own archive book. Manual cover/lock: conflict. expected_cover is current.cover of library_get_series. Undoable. Example: {"request_key":"c1","series_id":12,"expected_cover":{"book_id":3,"path":"ab/x.png","automatic":true},"cover":{"book_id":3,"page":2,"quality_compared":true,"reason":"p1 is an ad"}}`, Annotations: write}, func(ctx context.Context, _ *mcp.CallToolRequest, in enrichment.CoverInput) (*mcp.CallToolResult, enrichment.Operation, error) {
		ctx, cancel := imageRequestContext(ctx, transportCtx)
		defer cancel()
		out, err := service.ImproveCover(ctx, subject, in)
		return nil, out, publicMCPToolError(err, "invalid cover selection or reused key", "metadata operation unavailable")
	})
	mcp.AddTool(server, &mcp.Tool{Name: "library_undo_metadata_operation", Description: `Atomically reverse the fields one enrichment actually changed, or remove the relation a relation operation added while unchanged, after rechecking authorization and exact after-values; unrelated later edits survive. request_key shares the enrichment retry namespace; replays never report a new change. Example: {"operation_id":"op-123","request_key":"undo-op-123"}`, Annotations: write}, func(ctx context.Context, _ *mcp.CallToolRequest, in enrichment.UndoInput) (*mcp.CallToolResult, enrichment.Operation, error) {
		out, err := service.Undo(ctx, subject, in)
		return nil, out, publicMCPToolError(err, "invalid undo request or reused key", "metadata undo unavailable")
	})
}
func (c *administrationHTTP) listMetadataOperations(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	user, _ := userFromContext(r.Context())
	values := []int64{0, 0, 20}
	for i, key := range []string{"series_id", "before", "limit"} {
		if text := r.URL.Query().Get(key); text != "" {
			n, err := strconv.ParseInt(text, 10, 32)
			if err != nil {
				jsonError(w, 400, "Invalid operation page")
				return
			}
			values[i] = n
		}
	}
	out, err := c.enrichment.List(r.Context(), delegated.Subject{UserID: user.ID}, values[0], values[1], int(values[2]))
	if err != nil {
		credentialError(w, err)
		return
	}
	jsonResponse(w, 200, out)
}
func (c *administrationHTTP) getMetadataOperation(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	user, _ := userFromContext(r.Context())
	out, err := c.enrichment.Get(r.Context(), delegated.Subject{UserID: user.ID}, chi.URLParam(r, "operationId"))
	if err != nil {
		credentialError(w, err)
		return
	}
	jsonResponse(w, 200, out)
}
func (c *administrationHTTP) undoMetadataOperation(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	user, _ := userFromContext(r.Context())
	var in enrichment.UndoInput
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&in); err != nil {
		jsonError(w, 400, "Invalid undo request")
		return
	}
	in.OperationID = chi.URLParam(r, "operationId")
	out, err := c.enrichment.Undo(r.Context(), delegated.Subject{UserID: user.ID}, in)
	if err != nil {
		credentialError(w, err)
		return
	}
	jsonResponse(w, 200, out)
}
