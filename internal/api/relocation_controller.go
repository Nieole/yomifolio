package api

import (
	"context"
	"fmt"
	"net/http"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/relocation"
)

type RelocationDetail = relocation.RelocationDetail
type RelocationDetails = relocation.RelocationDetails
type RelocationPolicy = relocation.RelocationPolicy
type RelocationSourceRoots = relocation.RelocationSourceRoots
type RelocationOperation = relocation.RelocationOperation

// mountRelocation mounts library relocation and restoration: checks, their details, confirmation and
// the operations it starts. Starting a check or an operation answers 202.
func (c *relocationHTTP) mountRelocation(r chi.Router) {
	jsonRoute(r, http.MethodGet, "/libraries/{libraryId}/relocation-source-roots", http.StatusOK, relocationRefusals, c.relocationSourceRoots)
	jsonBodyRoute(r, http.MethodPost, "/libraries/{libraryId}/relocation-plans", http.StatusAccepted, relocationRefusals, c.createRelocationPlan)
	jsonRoute(r, http.MethodGet, "/libraries/{libraryId}/relocation-plans/latest", http.StatusOK, relocationRefusals, c.latestRelocationPlan)
	jsonRoute(r, http.MethodGet, "/libraries/{libraryId}/relocation-restoration", http.StatusOK, relocationRefusals, c.getRelocationRestoration)
	jsonRoute(r, http.MethodPost, "/libraries/{libraryId}/relocation-restoration/checks", http.StatusAccepted, relocationRefusals, c.createRestorationCheck)
	jsonBodyRoute(r, http.MethodPost, "/libraries/{libraryId}/relocation-restoration/release", http.StatusAccepted, relocationRefusals, c.releaseRelocationProtection)
	jsonRoute(r, http.MethodGet, "/relocation-plans/{planId}", http.StatusOK, relocationRefusals, c.getRelocationPlan)
	jsonRoute(r, http.MethodGet, "/relocation-plans/{planId}/details", http.StatusOK, relocationRefusals, c.relocationDetails)
	jsonBodyRoute(r, http.MethodPost, "/relocation-plans/{planId}/commit", http.StatusAccepted, relocationRefusals, c.commitRelocationPlan)
	jsonRoute(r, http.MethodGet, "/relocation-operations/{operationId}", http.StatusOK, relocationRefusals, c.getRelocationOperation)
}

func (c *relocationHTTP) relocationSourceRoots(r *http.Request) (RelocationSourceRoots, error) {
	id, err := parseID(r, "libraryId")
	if err != nil {
		return RelocationSourceRoots{}, err
	}
	return c.relocation.SourceRoots(r.Context(), id)
}

// RelocationCheckInput is what a relocation check maps: from the source root (the library's root
// when empty) to the target root.
type RelocationCheckInput struct {
	SourceRoot string `json:"source_root"`
	TargetRoot string `json:"target_root"`
}

func (c *relocationHTTP) createRelocationPlan(r *http.Request, in RelocationCheckInput) (RelocationPlan, error) {
	id, err := parseID(r, "libraryId")
	if err != nil {
		return RelocationPlan{}, err
	}
	if in.TargetRoot == "" {
		return RelocationPlan{}, errRelocationTargetRequired
	}
	plan, err := c.moves.Preview(r.Context(), id, in.SourceRoot, in.TargetRoot)
	if err != nil {
		return RelocationPlan{}, taskLaunchError(err)
	}
	return relocationPlanOf(plan), nil
}

// RelocationConfirmation confirms a checked relocation; accept_anomalies accepts the file anomalies
// the check reported.
type RelocationConfirmation struct {
	AcceptAnomalies bool `json:"accept_anomalies"`
}

func (c *relocationHTTP) commitRelocationPlan(r *http.Request, in RelocationConfirmation) (RelocationOperation, error) {
	id, err := parseID(r, "planId")
	if err != nil {
		return RelocationOperation{}, err
	}
	op, err := c.moves.Confirm(r.Context(), id, in.AcceptAnomalies)
	if err != nil {
		return RelocationOperation{}, taskLaunchError(err)
	}
	return op, nil
}

func (c *relocationHTTP) getRelocationOperation(r *http.Request) (RelocationOperation, error) {
	id, err := parseID(r, "operationId")
	if err != nil {
		return RelocationOperation{}, err
	}
	return c.relocation.Operation(r.Context(), id)
}

// reconciledPlan is plan with a check whose run already ended recorded as ended.
func (c *relocationHTTP) reconciledPlan(ctx context.Context, plan relocation.RelocationPlan) (RelocationPlan, error) {
	plan, err := c.moves.ReconcilePlan(ctx, plan)
	if err != nil {
		return RelocationPlan{}, err
	}
	return relocationPlanOf(plan), nil
}

func (c *relocationHTTP) getRelocationPlan(r *http.Request) (RelocationPlan, error) {
	id, err := parseID(r, "planId")
	if err != nil {
		return RelocationPlan{}, err
	}
	plan, err := c.relocation.Get(r.Context(), id)
	if err != nil {
		return RelocationPlan{}, err
	}
	return c.reconciledPlan(r.Context(), plan)
}

func (c *relocationHTTP) latestRelocationPlan(r *http.Request) (RelocationPlan, error) {
	id, err := parseID(r, "libraryId")
	if err != nil {
		return RelocationPlan{}, err
	}
	plan, err := c.relocation.Latest(r.Context(), id)
	if err != nil {
		return RelocationPlan{}, err
	}
	return c.reconciledPlan(r.Context(), plan)
}

// relocationDetailKinds are the detail categories a check lists; no kind lists them all.
var relocationDetailKinds = map[string]bool{"": true, "blocker": true, "anomaly": true, "mapping": true, "policy": true}

func (c *relocationHTTP) relocationDetails(r *http.Request) (RelocationDetails, error) {
	id, err := parseID(r, "planId")
	if err != nil {
		return RelocationDetails{}, err
	}
	kind := r.URL.Query().Get("kind")
	if !relocationDetailKinds[kind] {
		return RelocationDetails{}, fmt.Errorf("%w: kind %q", errInvalidQuery, kind)
	}
	offset, err := parseQueryInt(r, "offset", 0)
	if err != nil {
		return RelocationDetails{}, err
	}
	limit, err := parseQueryInt(r, "limit", 50)
	if err != nil {
		return RelocationDetails{}, err
	}
	if limit <= 0 {
		limit = 50
	}
	return c.relocation.Details(r.Context(), id, kind, offset, limit)
}
