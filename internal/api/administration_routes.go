package api

import "github.com/go-chi/chi/v5"

// SetupAdministrationRoutes mounts the standalone administration family.
func (h *Host) SetupAdministrationRoutes(r chi.Router) {
	r.Route("/api", func(r chi.Router) { r.Use(h.administration.authGate); h.administration.mount(r) })
}
func (c *administrationHTTP) mount(r chi.Router) {
	r.Get("/mcp/operations", c.listMetadataOperations)
	r.Get("/mcp/operations/{operationId}", c.getMetadataOperation)
	r.Post("/mcp/operations/{operationId}/undo", c.undoMetadataOperation)
	r.Post("/mcp/operations/{operationId}/cleanup", c.cleanupMetadataOperation)
	r.Get("/mcp/cleanups/{cleanupId}", c.inspectMetadataCleanup)
	r.Get("/mcp/credentials", c.listMCPCredentials)
	r.Post("/mcp/credentials", c.issueMCPCredential)
	r.Patch("/mcp/credentials/{credentialId}", c.narrowMCPCredential)
	r.Delete("/mcp/credentials/{credentialId}", c.revokeMCPCredential)
	c.mountIdentification(r)
	c.mountSession(r)
	c.mountAccounts(r)
	c.mountSettings(r)
	r.Get("/system/koreader", c.getKOReaderSettings)
	r.Get("/system/koreader/accounts", c.listKOReaderAccounts)
	r.Get("/system/koreader/unmatched", c.listKOReaderUnmatched)
	r.Get("/system/koreader/devices", c.getKOReaderDeviceDiagnostics)
	r.Post("/system/koreader", c.updateKOReaderSettings)
	r.Post("/system/koreader/accounts", c.createKOReaderAccount)
	r.Post("/system/koreader/accounts/{accountId}/rotate-key", c.rotateKOReaderAccountKey)
	r.Post("/system/koreader/accounts/{accountId}/toggle", c.toggleKOReaderAccount)
	r.Delete("/system/koreader/accounts/{accountId}", c.deleteKOReaderAccount)
	r.Delete("/system/koreader/progress/{progressId}", c.resetKOReaderProgress)
}
