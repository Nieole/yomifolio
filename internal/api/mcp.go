package api

import (
	"context"
	"net"
	"net/http"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"yomifolio/internal/application/delegated"
	"yomifolio/internal/application/enrichment"
	"yomifolio/internal/application/identification"
	"yomifolio/internal/config"
)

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
			granted := newGrantedTools(capabilities)
			server := mcp.NewServer(&mcp.Implementation{Name: "yomifolio-library", Version: "1"}, &mcp.ServerOptions{Instructions: mcpInstructions(granted)})
			listOnlyGranted(server, granted)
			type input struct {
				SeriesID int64 `json:"series_id" jsonschema:"positive series identifier"`
			}
			mcp.AddTool(server, &mcp.Tool{Name: "library_get_series", Description: `Read one series by ID: name, title, directory name and library ID. Take IDs from library_find_series results. Example: {"series_id": 12}`, Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true, IdempotentHint: true, OpenWorldHint: new(bool)}}, func(ctx context.Context, _ *mcp.CallToolRequest, in input) (*mcp.CallToolResult, delegated.Series, error) {
				out, err := service.GetSeries(ctx, subject, in.SeriesID)
				if err != nil {
					return nil, delegated.Series{}, errMCPDenied
				}
				return nil, out, nil
			})
			registerDiscoveryTools(server, service, subject, r.Context())
			registerMCPImages(server, service, subject, r.Context())
			registerMCPRuns(server, service, subject)
			if enrichmentService != nil {
				registerMCPEnrichment(server, enrichmentService, subject)
				registerMCPCleanup(server, enrichmentService, subject, r.Context())
				registerMCPRelations(server, enrichmentService, subject)
				registerMCPCorrections(server, enrichmentService, subject, r.Context())
			}
			if identificationService != nil {
				registerMCPIdentification(server, identificationService, subject)
				registerMCPResearch(server, identificationService, subject)
				registerMCPIdentificationCorrections(server, identificationService, subject)
				registerMCPIdentificationImages(server, identificationService, subject, r.Context())
				registerMCPInspection(server, identificationService, subject, granted[delegated.MetadataWrite])
			}
			return server
		}, &mcp.StreamableHTTPOptions{Stateless: true, JSONResponse: true, DisableLocalhostProtection: true})
		r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
		serveBoundedMCP(w, r, handler)
	})
}
