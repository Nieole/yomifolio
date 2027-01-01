package api

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/application"
	"yomifolio/internal/organize"
)

// SmartFilter is a smart collection's saved conditions, order and page size.
type SmartFilter = organize.SmartFilter

// UpsertSmartFilterRequest is the conditions, order and page size a smart collection is saved with.
type UpsertSmartFilterRequest = organize.SaveSmartFilter

// SmartFilterRef names the smart collection a deletion removed.
type SmartFilterRef struct {
	ID int64 `json:"id"`
}

// mountSmartFilters serves the smart collections a library's shelf saves. Saving under a name the
// library already uses replaces that filter, so a save answers as a creation either way.
func (c *organizationHTTP) mountSmartFilters(r chi.Router) {
	refusals := smartFilterRefusals
	r.Route("/libraries/{libraryId}/smart-filters", func(r chi.Router) {
		jsonRoute(r, http.MethodGet, "/", http.StatusOK, refusals, c.listSmartFilters)
		jsonBodyRoute(r, http.MethodPost, "/", http.StatusCreated, refusals, c.upsertSmartFilter)
	})
	jsonBodyRoute(r, http.MethodPut, "/smart-filters/{filterId}", http.StatusOK, refusals, c.updateSmartFilter)
	jsonRoute(r, http.MethodDelete, "/smart-filters/{filterId}", http.StatusOK, refusals, c.deleteSmartFilter)
}

func (c *organizationHTTP) listSmartFilters(r *http.Request) ([]SmartFilter, error) {
	id, err := parseID(r, "libraryId")
	if err != nil {
		return nil, err
	}
	return c.shelves.List(r.Context(), id)
}

func (c *organizationHTTP) upsertSmartFilter(r *http.Request, in UpsertSmartFilterRequest) (SmartFilter, error) {
	id, err := parseID(r, "libraryId")
	if err != nil {
		return SmartFilter{}, err
	}
	shelf, err := c.shelves.Save(r.Context(), id, in)
	if err == nil {
		c.refreshShelves()
	}
	return shelf, err
}

func (c *organizationHTTP) updateSmartFilter(r *http.Request, in UpsertSmartFilterRequest) (SmartFilter, error) {
	id, err := parseID(r, "filterId")
	if err != nil {
		return SmartFilter{}, err
	}
	shelf, err := c.shelves.Update(r.Context(), id, in)
	if err == nil {
		c.refreshShelves()
	}
	return shelf, err
}

func (c *organizationHTTP) deleteSmartFilter(r *http.Request) (SmartFilterRef, error) {
	id, err := parseID(r, "filterId")
	if err != nil {
		return SmartFilterRef{}, err
	}
	if err := c.shelves.Delete(r.Context(), id); err != nil {
		return SmartFilterRef{}, err
	}
	c.refreshShelves()
	return SmartFilterRef{ID: id}, nil
}

func (c *organizationHTTP) refreshShelves() {
	c.publish(application.Refresh{Areas: []application.RefreshArea{application.RefreshCollections}})
}
