package api

import (
	"context"
	"encoding/json"
	"reflect"
	"slices"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"yomifolio/internal/application/delegated"
)

// listingCapability names the grant a tool needs to appear in a listing. Run reads follow the
// credential's own work, so they need some granted capability rather than one particular grant.
var listingCapability = map[string]string{
	"library_get_series":                  delegated.Read,
	"library_find_series":                 delegated.Read,
	"library_list_books":                  delegated.Read,
	"library_get_book_clues":              delegated.Read,
	"library_get_metadata_operation":      delegated.Read,
	"library_list_metadata_operations":    delegated.Read,
	"library_get_series_cover":            delegated.Read,
	"library_get_page_thumbnails":         delegated.Read,
	"library_get_identification_progress": delegated.Read,
	"library_get_identification_images":   delegated.Read,
	"library_find_duplicate_series":       delegated.Read,
	"library_get_tag_usage":               delegated.Read,
	"library_report_series_issue":         delegated.Read,

	"library_undo_metadata_operation": delegated.MetadataWrite,
	"library_research_series":         delegated.MetadataWrite,
	"library_add_series_relation":     delegated.MetadataWrite,
	"library_correct_series_authors":  delegated.MetadataWrite,
	"library_improve_series_cover":    delegated.MetadataWrite,

	"library_claim_identification_batch":     delegated.MetadataWrite,
	"library_submit_identification_verdicts": delegated.MetadataWrite,
	"library_replace_identification":         delegated.MetadataWrite,
	"library_correct_series_field":           delegated.MetadataWrite,

	"library_start_scan": delegated.ScanControl,

	"library_start_metadata_cleanup":     delegated.Cleanup,
	"library_get_metadata_cleanup":       delegated.Cleanup,
	"library_cleanup_metadata_operation": delegated.Cleanup,

	"library_get_run":    "",
	"library_wait_run":   "",
	"library_cancel_run": "",
	"library_list_runs":  "",
}

// grantedTools is the capability set a credential currently holds, used only to decide which
// tools a listing may show.
type grantedTools map[string]bool

func newGrantedTools(capabilities []string) grantedTools {
	tools := make(grantedTools, len(capabilities))
	for _, capability := range capabilities {
		tools[capability] = true
	}
	return tools
}

// allows reports whether a listing for these grants may name the tool.
func (t grantedTools) allows(name string) bool {
	capability, known := listingCapability[name]
	if !known {
		return true
	}
	if capability == "" {
		return len(t) > 0
	}
	return t[capability]
}

// listOnlyGranted hides the tools a credential does not currently hold. Every handler still
// authorizes its own operation, so the listing discloses grants without becoming the boundary.
func listOnlyGranted(server *mcp.Server, tools grantedTools) {
	server.AddReceivingMiddleware(func(next mcp.MethodHandler) mcp.MethodHandler {
		return func(ctx context.Context, method string, request mcp.Request) (mcp.Result, error) {
			result, err := next(ctx, method, request)
			if method != "tools/list" || err != nil {
				return result, err
			}
			listed, ok := result.(*mcp.ListToolsResult)
			if !ok {
				return result, err
			}
			filtered := *listed
			filtered.Tools = slices.DeleteFunc(slices.Clone(listed.Tools), func(tool *mcp.Tool) bool { return !tools.allows(tool.Name) })
			return &filtered, nil
		}
	})
}

// retiredTools are names outside the tool surface that clients may still call. They are
// refused alike, pointing at the identification loop.
var retiredTools = []string{
	"library_search_sources", "library_get_source_search", "library_propose_match",
	"library_get_match_proposal", "library_get_enrichment_state", "library_enrich_metadata",
	"library_enrich_metadata_batch", "library_assess_match", "library_get_model_operation",
}

const retiredToolRefusal = "tool retired; identify series with library_claim_identification_batch then library_submit_identification_verdicts, and read current values with library_get_series"

// refuseRetired answers every call to a retired tool with the same refusal and next step.
func refuseRetired(server *mcp.Server) {
	server.AddReceivingMiddleware(func(next mcp.MethodHandler) mcp.MethodHandler {
		return func(ctx context.Context, method string, request mcp.Request) (mcp.Result, error) {
			if params, ok := request.GetParams().(*mcp.CallToolParamsRaw); ok && method == "tools/call" && slices.Contains(retiredTools, params.Name) {
				return &mcp.CallToolResult{IsError: true, Content: []mcp.Content{&mcp.TextContent{Text: retiredToolRefusal}}}, nil
			}
			return next(ctx, method, request)
		}
	})
}

// copyStructuredAsText gives every successful structured result its JSON text copy, so clients
// that read only text content see the same payload. Tools need not remember it themselves.
func copyStructuredAsText(server *mcp.Server) {
	server.AddReceivingMiddleware(func(next mcp.MethodHandler) mcp.MethodHandler {
		return func(ctx context.Context, method string, request mcp.Request) (mcp.Result, error) {
			result, err := next(ctx, method, request)
			called, ok := result.(*mcp.CallToolResult)
			if method != "tools/call" || err != nil || !ok || called.IsError || called.StructuredContent == nil {
				return result, err
			}
			raw, e := json.Marshal(called.StructuredContent)
			if e != nil || hasTextCopy(called.Content, raw) {
				return result, err
			}
			copied := *called
			copied.Content = append([]mcp.Content{&mcp.TextContent{Text: string(raw)}}, called.Content...)
			return &copied, nil
		}
	})
}

func hasTextCopy(content []mcp.Content, raw []byte) bool {
	var want any
	if json.Unmarshal(raw, &want) != nil {
		return false
	}
	for _, block := range content {
		text, ok := block.(*mcp.TextContent)
		if !ok {
			continue
		}
		var got any
		if json.Unmarshal([]byte(text.Text), &got) == nil && reflect.DeepEqual(got, want) {
			return true
		}
	}
	return false
}
