package api

import (
	"context"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"yomifolio/internal/application/delegated"
	"yomifolio/internal/application/identification"
)

const identificationProgressDescription = `Count series per identification status (unprocessed, identified, needs_human, needs_recheck, not_found, owner_reviewed) in the libraries this credential may read. Use it to see how far identification has come. Example: {"library_ids":[1]} or {} for all granted libraries.`

func registerMCPIdentification(server *mcp.Server, service *identification.Service, subject delegated.Subject) {
	annotations := &mcp.ToolAnnotations{ReadOnlyHint: true, IdempotentHint: true, OpenWorldHint: new(bool)}
	mcp.AddTool(server, &mcp.Tool{Name: "library_get_identification_progress", Description: identificationProgressDescription, Annotations: annotations}, func(ctx context.Context, _ *mcp.CallToolRequest, in identification.ProgressInput) (*mcp.CallToolResult, identification.Progress, error) {
		out, err := service.Progress(ctx, subject, in)
		return nil, out, publicMCPToolError(err, "invalid library_ids; pass at most 256 positive IDs of granted libraries, or {} for all", "identification progress unavailable; retry later")
	})
}
