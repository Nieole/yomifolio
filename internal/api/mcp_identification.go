package api

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"yomifolio/internal/application/delegated"
	"yomifolio/internal/application/identification"
	"yomifolio/internal/bookcontent"
)

const identificationProgressDescription = `Count series per identification status (unprocessed, identified, needs_human, needs_recheck, not_found, owner_reviewed) in the libraries this credential may read. Use it to see how far identification has come. Example: {"library_ids":[1]} or {} for all granted libraries.`

const identificationImagesDescription = `JPEG thumbnails (max 384 px, 96 KiB each, 256 KiB per result) of one series: its local cover, 1..3 pages of book_id, and covers of up to 3 evidence-packet candidates. Candidate covers come only from the packet; unavailable ones are listed with a reason. Example: {"series_id":12,"book_id":345,"pages":[1],"candidates":[{"source":"bangumi","entry_id":"1234"}]}`

func registerMCPIdentification(server *mcp.Server, service *identification.Service, subject delegated.Subject, transportCtx context.Context) {
	annotations := &mcp.ToolAnnotations{ReadOnlyHint: true, IdempotentHint: true, OpenWorldHint: new(bool)}
	mcp.AddTool(server, &mcp.Tool{Name: "library_get_identification_progress", Description: identificationProgressDescription, Annotations: annotations}, func(ctx context.Context, _ *mcp.CallToolRequest, in identification.ProgressInput) (*mcp.CallToolResult, identification.Progress, error) {
		out, err := service.Progress(ctx, subject, in)
		return nil, out, publicMCPToolError(err, "invalid library_ids; pass at most 256 positive IDs of granted libraries, or {} for all", "identification progress unavailable; retry later")
	})
	mcp.AddTool(server, &mcp.Tool{Name: "library_get_identification_images", Description: identificationImagesDescription, Annotations: annotations}, func(ctx context.Context, _ *mcp.CallToolRequest, in identification.ImagesInput) (*mcp.CallToolResult, any, error) {
		ctx, cancel := imageRequestContext(ctx, transportCtx)
		defer cancel()
		out, err := service.Images(ctx, subject, in)
		return identificationImagesResult(out, err)
	})
}

// identificationImagesResult carries its own JSON text copy so the budget check measures the
// result exactly as sent.
func identificationImagesResult(out identification.IdentificationImages, err error) (*mcp.CallToolResult, any, error) {
	const budget = "identification images exceed the 256 KiB result budget; request fewer pages or candidates"
	switch {
	case errors.Is(err, identification.ErrImageBudget), errors.Is(err, bookcontent.ErrEvidenceLimit):
		return nil, nil, errors.New(budget)
	case errors.Is(err, bookcontent.ErrPageNotFound):
		return nil, nil, errors.New("page outside current book; pages are one-based")
	case err != nil:
		return nil, nil, publicMCPToolError(err, "pass pages (1..3 distinct positive pages) together with book_id and at most 3 candidates; the selected pages alone may also exceed the 256 KiB result budget", "identification images unavailable; no original-file fallback")
	}
	raw, err := json.Marshal(out)
	if err != nil {
		return nil, nil, errors.New("identification images unavailable")
	}
	content := []mcp.Content{&mcp.TextContent{Text: string(raw)}}
	for _, img := range out.Images {
		content = append(content, &mcp.ImageContent{Data: img.Data, MIMEType: "image/jpeg"})
	}
	result := &mcp.CallToolResult{Content: content, StructuredContent: out}
	if wire, e := json.Marshal(result); e != nil || len(wire)+1024 > delegated.MaxImageResultBytes {
		return nil, nil, errors.New(budget)
	}
	return result, nil, nil
}
