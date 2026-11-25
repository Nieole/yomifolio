package api

import (
	"context"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"yomifolio/internal/application/delegated"
	"yomifolio/internal/application/identification"
)

const identificationProgressDescription = `Count series per identification status (unprocessed, identified, needs_human, needs_recheck, not_found, owner_reviewed) in the libraries this credential may read. Use it to see how far identification has come. Example: {"library_ids":[1]} or {} for all granted libraries.`

const claimDescription = `Claim up to 20 unprocessed series with their evidence packets under a 30-minute lease; parallel claims never overlap. Judge each, then call library_submit_identification_verdicts. With no series, empty_reason is all_processed, prefetch_pending or all_claimed. Example: {"library_ids":[1],"limit":20}`

const submitDescription = `Submit one verdict per claimed series with a one-sentence reason: identify (packet candidates, several sources ok), not_found, or report with a category. Results are per series, not atomic; the same request_key replays. Example: {"request_key":"b1","verdicts":[{"series_id":12,"verdict":"identify","identifications":[{"source":"bangumi","entry_id":"101"}],"reason":"title matches"}]}`

func registerMCPIdentification(server *mcp.Server, service *identification.Service, subject delegated.Subject) {
	annotations := &mcp.ToolAnnotations{ReadOnlyHint: true, IdempotentHint: true, OpenWorldHint: new(bool)}
	mcp.AddTool(server, &mcp.Tool{Name: "library_get_identification_progress", Description: identificationProgressDescription, Annotations: annotations}, func(ctx context.Context, _ *mcp.CallToolRequest, in identification.ProgressInput) (*mcp.CallToolResult, identification.Progress, error) {
		out, err := service.Progress(ctx, subject, in)
		return nil, out, publicMCPToolError(err, "invalid library_ids; pass at most 256 positive IDs of granted libraries, or {} for all", "identification progress unavailable; retry later")
	})
	mcp.AddTool(server, &mcp.Tool{Name: "library_claim_identification_batch", Description: claimDescription, Annotations: &mcp.ToolAnnotations{OpenWorldHint: new(bool)}}, func(ctx context.Context, _ *mcp.CallToolRequest, in identification.ClaimInput) (*mcp.CallToolResult, identification.ClaimResult, error) {
		out, err := service.Claim(ctx, subject, in)
		return nil, out, publicMCPToolError(err, "invalid claim; pass limit 1-20 and positive IDs of granted libraries, or {}", "claim unavailable; retry later")
	})
	mcp.AddTool(server, &mcp.Tool{Name: "library_submit_identification_verdicts", Description: submitDescription, Annotations: &mcp.ToolAnnotations{IdempotentHint: true, OpenWorldHint: new(bool)}}, func(ctx context.Context, _ *mcp.CallToolRequest, in identification.SubmitInput) (*mcp.CallToolResult, identification.SubmitResult, error) {
		out, err := service.Submit(ctx, subject, in)
		return nil, out, publicMCPToolError(err, "invalid submission; pass a request_key of at most 128 bytes not used for a different submission, and 1-20 verdicts", "submission unavailable; retry later")
	})
}
