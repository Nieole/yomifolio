package api

import "github.com/go-chi/chi/v5"

// SetupAdministrationRoutes mounts the standalone administration family.
func (h *Host) SetupAdministrationRoutes(r chi.Router) {
	r.Route("/api", func(r chi.Router) { r.Use(h.administration.authGate); h.administration.mount(r) })
}
func (c *administrationHTTP) mount(r chi.Router) {
	c.mountMCPAdministration(r)
	c.mountIdentification(r)
	c.mountSession(r)
	c.mountAccounts(r)
	c.mountSettings(r)
	c.mountKOReader(r)
}
