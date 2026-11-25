package api

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"yomifolio/internal/application/delegated"
	"yomifolio/internal/application/enrichment"
	"yomifolio/internal/application/identification"
	"yomifolio/internal/config"
)

func credentialError(w http.ResponseWriter, err error) {
	status := http.StatusInternalServerError
	message := "Credential operation failed"
	if errors.Is(err, delegated.ErrDenied) {
		status = http.StatusForbidden
		message = "Credential access denied"
	}
	if errors.Is(err, delegated.ErrInvalid) {
		status = http.StatusBadRequest
		message = "Invalid restrictions: only narrowing is allowed"
	}
	jsonError(w, status, message)
}
func (c *administrationHTTP) listMCPCredentials(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	user, _ := userFromContext(r.Context())
	out, err := c.delegated.List(r.Context(), user.ID)
	if err != nil {
		credentialError(w, err)
		return
	}
	jsonResponse(w, 200, out)
}
func decodeRestrictions(w http.ResponseWriter, r *http.Request) (delegated.Restrictions, bool) {
	var in delegated.Restrictions
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&in); err != nil {
		jsonError(w, 400, "Invalid credential restrictions")
		return in, false
	}
	return in, true
}
func (c *administrationHTTP) issueMCPCredential(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	in, ok := decodeRestrictions(w, r)
	if !ok {
		return
	}
	user, _ := userFromContext(r.Context())
	out, err := c.delegated.Issue(r.Context(), user.ID, in)
	if err != nil {
		credentialError(w, err)
		return
	}
	jsonResponse(w, 200, out)
}
func (c *administrationHTTP) narrowMCPCredential(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	in, ok := decodeRestrictions(w, r)
	if !ok {
		return
	}
	user, _ := userFromContext(r.Context())
	out, err := c.delegated.Narrow(r.Context(), user.ID, chi.URLParam(r, "credentialId"), in)
	if err != nil {
		credentialError(w, err)
		return
	}
	jsonResponse(w, 200, out)
}
func (c *administrationHTTP) revokeMCPCredential(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	user, _ := userFromContext(r.Context())
	if err := c.delegated.Revoke(r.Context(), user.ID, chi.URLParam(r, "credentialId")); err != nil {
		credentialError(w, err)
		return
	}
	jsonResponse(w, 200, map[string]bool{"revoked": true})
}

func privateMCPHost(host string) bool {
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && (ip.IsLoopback() || ip.IsPrivate())
}

// MCP trusts no forwarded Host. A proxy must preserve the configured authority,
// strip client forwarding headers, and be explicitly trusted for TLS/client IP.
func mcpRequestAllowed(r *http.Request, cfg config.Config) bool {
	u, err := cfg.MCP.Origin()
	if err != nil || u == nil || !strings.EqualFold(r.Host, u.Host) {
		return false
	}
	if len(r.Header.Values("Origin")) > 1 {
		return false
	}
	if origin := r.Header.Get("Origin"); origin != "" && origin != u.Scheme+"://"+u.Host {
		return false
	}
	secure := r.TLS != nil
	trusted := ipInAnyCIDR(net.ParseIP(remoteHost(r.RemoteAddr)), cfg.Server.TrustedProxies)
	if trusted && forwardedRequestProto(r) != "" {
		secure = strings.EqualFold(forwardedRequestProto(r), "https")
	}
	if u.Scheme == "https" {
		return secure
	}
	if u.Scheme != "http" || !cfg.MCP.AllowLANHTTP || !privateMCPHost(u.Hostname()) {
		return false
	}
	// Forwarding must not disguise a public client as a private proxy.
	peer := remoteHost(r.RemoteAddr)
	if trusted {
		forwarded := forwardedClientIP(r)
		if forwarded == "" {
			return false
		}
		peer = forwarded
	}
	return privateMCPHost(peer)
}

// mcpSeries is a series' identity with the current field values that expected-value checks
// compare against.
type mcpSeries struct {
	delegated.Series
	Current *enrichment.State `json:"current,omitempty"`
}

// mcpInstructions is the initialization guidance: the identification loop first, then one line
// per primitive outside it.
const mcpInstructions = `Identify the library's series in a loop:
1. library_claim_identification_batch claims up to 20 unprocessed series with their evidence packets.
2. Judge each packet, then library_submit_identification_verdicts: identify (one or more source entries), not_found, or report when the choice is too hard to make (several plausible candidates, unsure edition, source silent but the work likely exists).
3. Claim again until empty_reason is all_processed.
Granted capabilities are the owner's consent: write directly, without asking a human first. Undo exists for every write.
Other tools:
- library_research_series: search the sources again for one series with your own query; results join its evidence packet.
- library_get_identification_progress: counts of series per identification state and prefetch progress.
- library_get_identification_images: local cover, chosen page thumbnails and candidate covers to compare; library_get_series_cover and library_get_page_thumbnails read the series' own images.
- library_get_series, library_find_series, library_list_books, library_get_book_clues: read a series, its books and file clues.
- library_replace_identification: replace your own wrong identification with another packet candidate; the unchanged fields the old entry filled are withdrawn.
- library_correct_series_field: correct one field value of a series.
- library_correct_series_authors: swap wrong author credits on one identified series.
- library_improve_series_cover: replace an archive-generated cover with a better page of the same series.
- library_add_series_relation: record a franchise relation between two series.
- library_undo_metadata_operation, library_get_metadata_operation, library_list_metadata_operations: undo and read receipts.
- library_find_duplicate_series, library_get_tag_usage: find duplicate series and inspect tag use.
- library_report_series_issue: flag a misgrouped folder, a duplicate or a tag problem without changing identification.
- library_start_metadata_cleanup, library_get_metadata_cleanup, library_cleanup_metadata_operation: reclaim old receipts' material (cleanup capability).
- library_start_scan and the run tools: start a scan and follow, wait on or cancel runs.`

func newMCPHandler(service *delegated.Service, enrichmentService *enrichment.Service, identificationService *identification.Service, manager *config.Manager) http.Handler {
	if service == nil {
		return nil
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		cfg := manager.Snapshot()
		if cfg.MCP.PublicURL == "" {
			http.NotFound(w, r)
			return
		}
		if !mcpRequestAllowed(r, cfg) {
			http.Error(w, "MCP transport access denied", http.StatusForbidden)
			return
		}
		// Cookies, query strings and forwarded credentials never authenticate an agent.
		values := r.Header.Values("Authorization")
		if r.URL.RawQuery != "" || len(values) != 1 || !strings.HasPrefix(values[0], "Bearer ") {
			http.Error(w, "MCP credential required", http.StatusUnauthorized)
			return
		}
		subject, err := service.Authenticate(r.Context(), strings.TrimPrefix(values[0], "Bearer "))
		if err != nil {
			http.Error(w, "MCP credential invalid", http.StatusUnauthorized)
			return
		}
		// Visibility follows the currently granted capabilities; the handlers below keep
		// authorizing their own operations, so a listing is never the access boundary.
		capabilities, err := service.GrantedCapabilities(r.Context(), subject)
		if err != nil {
			http.Error(w, "MCP credential invalid", http.StatusUnauthorized)
			return
		}
		// The strict canonical authority check above replaces SDK localhost-only Host
		// protection, permitting explicitly configured HTTPS reverse proxies.
		handler := mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server {
			server := mcp.NewServer(&mcp.Implementation{Name: "yomifolio-library", Version: "1"}, &mcp.ServerOptions{Instructions: mcpInstructions})
			refuseRetired(server)
			listOnlyGranted(server, newGrantedTools(capabilities))
			copyStructuredAsText(server)
			type input struct {
				SeriesID int64 `json:"series_id" jsonschema:"positive series identifier"`
			}
			mcp.AddTool(server, &mcp.Tool{Name: "library_get_series", Description: `Read the identity of one authorized series and its current field values; current.authors and current.cover are the expected values for author and cover primitives. Unknown and unauthorized IDs are denied alike. Example: {"series_id":12}`, Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true, IdempotentHint: true, OpenWorldHint: new(bool)}}, func(ctx context.Context, _ *mcp.CallToolRequest, in input) (*mcp.CallToolResult, mcpSeries, error) {
				out, err := service.GetSeries(ctx, subject, in.SeriesID)
				if err != nil {
					return nil, mcpSeries{}, errMCPDenied
				}
				view := mcpSeries{Series: out}
				if enrichmentService != nil {
					state, e := enrichmentService.State(ctx, subject, in.SeriesID)
					if e != nil {
						return nil, mcpSeries{}, publicMCPToolError(e, "invalid series", "series unavailable")
					}
					view.Current = &state
				}
				return nil, view, nil
			})
			registerDiscoveryTools(server, service, subject, r.Context())
			registerMCPImages(server, service, subject, r.Context())
			registerMCPRuns(server, service, subject)
			if enrichmentService != nil {
				registerMCPEnrichment(server, enrichmentService, subject, r.Context())
				registerMCPCleanup(server, enrichmentService, subject, r.Context())
			}
			if identificationService != nil {
				registerMCPIdentification(server, identificationService, subject, r.Context())
			}
			return server
		}, &mcp.StreamableHTTPOptions{Stateless: true, JSONResponse: true, DisableLocalhostProtection: true})
		r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
		serveBoundedMCP(w, r, handler)
	})
}
