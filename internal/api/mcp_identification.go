package api

import (
	"context"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"yomifolio/internal/application/delegated"
	"yomifolio/internal/application/identification"
)

const identificationProgressDescription = `Count series per identification status (unprocessed, identified, needs_human, needs_recheck, not_found, owner_reviewed) in the libraries this credential may read. Use it to see how far identification has come. Example: {"library_ids":[1]} or {} for all granted libraries.`

const researchSeriesDescription = `Search the catalog sources again for one series with your own term (1..100 chars) and merge the results into its evidence packet; earlier candidates stay. Returns run_id at once; read or cancel it with library_get_run / library_cancel_run, disconnect does not cancel. Example: {"series_id":7,"query":"Foo Bar Ken Akamatsu"}`

func registerMCPIdentification(server *mcp.Server, service *identification.Service, subject delegated.Subject) {
	annotations := &mcp.ToolAnnotations{ReadOnlyHint: true, IdempotentHint: true, OpenWorldHint: new(bool)}
	mcp.AddTool(server, &mcp.Tool{Name: "library_get_identification_progress", Description: identificationProgressDescription, Annotations: annotations}, func(ctx context.Context, _ *mcp.CallToolRequest, in identification.ProgressInput) (*mcp.CallToolResult, identification.Progress, error) {
		out, err := service.Progress(ctx, subject, in)
		return nil, out, publicMCPToolError(err, "invalid library_ids; pass at most 256 positive IDs of granted libraries, or {} for all", "identification progress unavailable; retry later")
	})
	mcp.AddTool(server, &mcp.Tool{Name: "library_research_series", Description: researchSeriesDescription, Annotations: &mcp.ToolAnnotations{DestructiveHint: new(false), OpenWorldHint: new(true)}}, func(ctx context.Context, _ *mcp.CallToolRequest, in identification.ResearchInput) (*mcp.CallToolResult, delegated.Run, error) {
		out, err := service.ResearchForCredential(ctx, subject, in)
		return nil, out, publicMCPToolError(err, "invalid query; pass 1..100 characters with a letter or digit and no control characters", "research unavailable; retry later")
	})
}
