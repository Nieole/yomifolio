package api

import (
	"database/sql"
	"errors"
	"net/http"

	"yomifolio/internal/relocation"
)

type RestorationRequest = relocation.RestorationRequest

// RelocationRestoration is what restoring a protected library starts from: the protection holding it
// (null when none does), the accepted relocation plan that set it, and the latest restoration check.
type RelocationRestoration struct {
	Protection *LibraryRelocationProtection `json:"protection"`
	Accepted   *RelocationPlan              `json:"accepted"`
	Check      *RelocationPlan              `json:"check"`
}

func (c *relocationHTTP) getRelocationRestoration(r *http.Request) (RelocationRestoration, error) {
	id, err := parseID(r, "libraryId")
	if err != nil {
		return RelocationRestoration{}, err
	}
	protection, err := c.store.LibraryRelocationProtection(r.Context(), id)
	if err != nil {
		return RelocationRestoration{}, err
	}
	state := RelocationRestoration{Protection: relocationProtectionOf(protection)}
	if protection != nil {
		accepted, err := c.relocation.Get(r.Context(), protection.PlanID)
		if err != nil {
			return RelocationRestoration{}, err
		}
		view := relocationPlanOf(accepted)
		state.Accepted = &view
	}
	check, err := c.relocation.LatestPurpose(r.Context(), id, "restoration")
	switch {
	case err == nil:
		view, err := c.reconciledPlan(r.Context(), check)
		if err != nil {
			return RelocationRestoration{}, err
		}
		state.Check = &view
	case !errors.Is(err, sql.ErrNoRows):
		return RelocationRestoration{}, err
	}
	return state, nil
}

func (c *relocationHTTP) createRestorationCheck(r *http.Request) (RelocationPlan, error) {
	id, err := parseID(r, "libraryId")
	if err != nil {
		return RelocationPlan{}, err
	}
	plan, err := c.moves.CheckRestoration(r.Context(), id)
	if err != nil {
		return RelocationPlan{}, taskLaunchError(err)
	}
	return relocationPlanOf(plan), nil
}

func (c *relocationHTTP) releaseRelocationProtection(r *http.Request, in RestorationRequest) (RelocationOperation, error) {
	id, err := parseID(r, "libraryId")
	if err != nil {
		return RelocationOperation{}, err
	}
	op, err := c.moves.Restore(r.Context(), id, in)
	if err != nil {
		return RelocationOperation{}, taskLaunchError(err)
	}
	return op, nil
}
