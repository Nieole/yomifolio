package api

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"yomifolio/internal/application/delegated"
	"yomifolio/internal/application/enrichment"
	"yomifolio/internal/application/identification"
	"yomifolio/internal/bookcontent"
)

const identificationProgressDescription = `Count series per identification status (unprocessed, identified, needs_human, needs_recheck, not_found, owner_reviewed) in the libraries this credential may read. Use it to see how far identification has come. Example: {"library_ids":[1]} or {} for all granted libraries.`

const researchSeriesDescription = `Search the catalog sources again for one series with your own term (1..100 chars) and merge the results into its evidence packet; earlier candidates stay. Returns run_id at once; read or cancel it with library_get_run / library_cancel_run, disconnect does not cancel. Example: {"series_id":7,"query":"Foo Bar Ken Akamatsu"}`

const identificationImagesDescription = `JPEG thumbnails (max 384 px, 96 KiB each, 256 KiB per result) of one series: its local cover, 1..3 pages of book_id, and covers of up to 3 evidence-packet candidates. Candidate covers come only from the packet; unavailable ones are listed with a reason. Example: {"series_id":12,"book_id":345,"pages":[1],"candidates":[{"source":"bangumi","entry_id":"1234"}]}`

const claimDescription = `Claim up to 20 unprocessed series with their evidence packets under a 30-minute lease; parallel claims never overlap. Judge each, then call library_submit_identification_verdicts. With no series, empty_reason is all_processed, prefetch_pending or all_claimed. Example: {"library_ids":[1],"limit":20}`

const submitDescription = `Submit one verdict per claimed series with a one-sentence reason: identify (packet candidates, several sources ok), not_found, or report with a category. Results are per series, not atomic; the same request_key replays. Example: {"request_key":"b1","verdicts":[{"series_id":12,"verdict":"identify","identifications":[{"source":"bangumi","entry_id":"101"}],"reason":"title matches"}]}`

const duplicatesDescription = `Find suspected duplicate series across the libraries this credential may read: same normalized directory name or title (reason same_name), or identified as the same source entry (same_source_entry). Groups are ordered by key; after_key exclusive, limit 1..50. Report findings with library_report_series_issue. Example: {"limit":20}`

const tagUsageDescription = `Count series per tag in the libraries this credential may read, ordered by tag name; after_name exclusive, limit 1..200 (default 100). Use it to spot near-duplicate or misused tags, then report with library_report_series_issue. Example: {"limit":100}`

const reportIssueDescription = `Report a problem of one series to the owner with a one-sentence reason: suspected_misgrouping, suspected_duplicate or tag_problem leave a note; challenged_human_identification disputes a human-confirmed identification and puts the series up for recheck. Changes no field. Example: {"series_id":12,"category":"suspected_duplicate","reason":"same work as series 40"}`

const replaceIdentificationDescription = `Replace an identification you (an agent) confirmed with another evidence-packet candidate of the same source. Unchanged fields from the old entry are withdrawn, then the new entry supplements; both leave receipts. Human-confirmed ones are refused: report them instead. Example: {"request_key":"r1","series_id":12,"source":"bangumi","entry_id":"202","reason":"volume count matches"}`

const correctFieldDescription = `Correct one field (title, summary, publisher, status, rating 0..10) whose current value is still what its source wrote. Needs a reason; returns an undoable receipt (library_undo_metadata_operation). Values changed by hand, imported, locked or already corrected are refused: report them. Example: {"request_key":"c1","series_id":12,"field":"publisher","value":"Kodansha","reason":"source typo"}`

func registerMCPIdentification(server *mcp.Server, service *identification.Service, subject delegated.Subject, transportCtx context.Context) {
	annotations := &mcp.ToolAnnotations{ReadOnlyHint: true, IdempotentHint: true, OpenWorldHint: new(bool)}
	mcp.AddTool(server, &mcp.Tool{Name: "library_get_identification_progress", Description: identificationProgressDescription, Annotations: annotations}, func(ctx context.Context, _ *mcp.CallToolRequest, in identification.ProgressInput) (*mcp.CallToolResult, identification.Progress, error) {
		out, err := service.Progress(ctx, subject, in)
		return nil, out, publicMCPToolError(err, "invalid library_ids; pass at most 256 positive IDs of granted libraries, or {} for all", "identification progress unavailable; retry later")
	})
	mcp.AddTool(server, &mcp.Tool{Name: "library_research_series", Description: researchSeriesDescription, Annotations: &mcp.ToolAnnotations{DestructiveHint: new(false), OpenWorldHint: new(true)}}, func(ctx context.Context, _ *mcp.CallToolRequest, in identification.ResearchInput) (*mcp.CallToolResult, delegated.Run, error) {
		out, err := service.ResearchForCredential(ctx, subject, in)
		return nil, out, publicMCPToolError(err, "invalid query; pass 1..100 characters with a letter or digit and no control characters", "research unavailable; retry later")
	})
	mcp.AddTool(server, &mcp.Tool{Name: "library_get_identification_images", Description: identificationImagesDescription, Annotations: annotations}, func(ctx context.Context, _ *mcp.CallToolRequest, in identification.ImagesInput) (*mcp.CallToolResult, any, error) {
		ctx, cancel := imageRequestContext(ctx, transportCtx)
		defer cancel()
		out, err := service.Images(ctx, subject, in)
		return identificationImagesResult(out, err)
	})
	mcp.AddTool(server, &mcp.Tool{Name: "library_find_duplicate_series", Description: duplicatesDescription, Annotations: annotations}, func(ctx context.Context, _ *mcp.CallToolRequest, in identification.DuplicatesInput) (*mcp.CallToolResult, identification.DuplicatesPage, error) {
		out, err := service.FindDuplicates(ctx, subject, in)
		return nil, out, publicMCPToolError(err, "invalid duplicate search; pass limit 1..50 and positive IDs of granted libraries, or {}", "duplicate search unavailable; retry later")
	})
	mcp.AddTool(server, &mcp.Tool{Name: "library_get_tag_usage", Description: tagUsageDescription, Annotations: annotations}, func(ctx context.Context, _ *mcp.CallToolRequest, in identification.TagUsageInput) (*mcp.CallToolResult, identification.TagUsagePage, error) {
		out, err := service.TagUsage(ctx, subject, in)
		return nil, out, publicMCPToolError(err, "invalid tag usage request; pass limit 1..200 and positive IDs of granted libraries, or {}", "tag usage unavailable; retry later")
	})
	mcp.AddTool(server, &mcp.Tool{Name: "library_report_series_issue", Description: reportIssueDescription, Annotations: &mcp.ToolAnnotations{OpenWorldHint: new(bool)}}, func(ctx context.Context, _ *mcp.CallToolRequest, in identification.IssueInput) (*mcp.CallToolResult, identification.IssueReceipt, error) {
		out, err := service.ReportIssue(ctx, subject, in)
		return nil, out, publicMCPToolError(err, "invalid report; category must be suspected_misgrouping, suspected_duplicate, tag_problem or challenged_human_identification (series with a human-confirmed identification only) with a reason of at most 300 characters; identification reports go through library_submit_identification_verdicts", "report unavailable; retry later")
	})
	mcp.AddTool(server, &mcp.Tool{Name: "library_claim_identification_batch", Description: claimDescription, Annotations: &mcp.ToolAnnotations{OpenWorldHint: new(bool)}}, func(ctx context.Context, _ *mcp.CallToolRequest, in identification.ClaimInput) (*mcp.CallToolResult, identification.ClaimResult, error) {
		out, err := service.Claim(ctx, subject, in)
		return nil, out, publicMCPToolError(err, "invalid claim; pass limit 1-20 and positive IDs of granted libraries, or {}", "claim unavailable; retry later")
	})
	mcp.AddTool(server, &mcp.Tool{Name: "library_submit_identification_verdicts", Description: submitDescription, Annotations: &mcp.ToolAnnotations{IdempotentHint: true, OpenWorldHint: new(bool)}}, func(ctx context.Context, _ *mcp.CallToolRequest, in identification.SubmitInput) (*mcp.CallToolResult, identification.SubmitResult, error) {
		out, err := service.Submit(ctx, subject, in)
		return nil, out, publicMCPToolError(err, "invalid submission; pass a request_key of at most 128 bytes not used for a different submission, and 1-20 verdicts", "submission unavailable; retry later")
	})
	mcp.AddTool(server, &mcp.Tool{Name: "library_replace_identification", Description: replaceIdentificationDescription, Annotations: &mcp.ToolAnnotations{IdempotentHint: true, OpenWorldHint: new(bool)}}, func(ctx context.Context, _ *mcp.CallToolRequest, in identification.ReplaceInput) (*mcp.CallToolResult, identification.ReplaceResult, error) {
		out, err := service.Replace(ctx, subject, in)
		return nil, out, publicMCPToolError(err, "invalid replacement; pass request_key (at most 128 bytes, not reused for a different request), series_id, source, entry_id and a reason of at most 300 characters", "replacement unavailable; retry with the same request_key")
	})
	mcp.AddTool(server, &mcp.Tool{Name: "library_correct_series_field", Description: correctFieldDescription, Annotations: &mcp.ToolAnnotations{IdempotentHint: true, OpenWorldHint: new(bool)}}, func(ctx context.Context, _ *mcp.CallToolRequest, in enrichment.CorrectionInput) (*mcp.CallToolResult, identification.CorrectionResult, error) {
		out, err := service.CorrectField(ctx, subject, in)
		return nil, out, publicMCPToolError(err, "invalid correction; field must be title, summary, publisher, status or rating (0..10), with a non-empty value, a reason of at most 300 characters and a request_key of 1-80 printable ASCII not reused for a different request", "correction unavailable; retry with the same request_key")
	})
}

// identificationImagesResult carries its own JSON text copy so the one budget check measures the
// result exactly as sent; an over-budget result is refused whole.
func identificationImagesResult(out identification.IdentificationImages, err error) (*mcp.CallToolResult, any, error) {
	const budget = "identification images exceed the 256 KiB result budget; request fewer pages or candidates"
	switch {
	case errors.Is(err, bookcontent.ErrEvidenceLimit):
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
