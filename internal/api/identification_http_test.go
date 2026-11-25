package api

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/application/identification"
)

// Confirming a pending candidate without a signed-in user is unauthenticated, not a server error.
func TestConfirmPendingCandidateWithoutUserIsUnauthorized(t *testing.T) {
	c := &administrationHTTP{identification: &identification.Service{}}
	router := chi.NewRouter()
	router.Post("/identification/pending/{seriesId}/confirm", c.confirmPendingCandidate)
	w := httptest.NewRecorder()
	router.ServeHTTP(w, httptest.NewRequest("POST", "/identification/pending/1/confirm", strings.NewReader(`{"source":"bangumi","entry_id":"1"}`)))
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("status %d %s", w.Code, w.Body)
	}
}
