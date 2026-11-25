package api

import (
	"errors"

	"yomifolio/internal/application/delegated"
)

// errMCPDenied names the next step for every denial alike, so it never tells an unknown
// object from an unauthorized one.
var errMCPDenied = errors.New("delegated access denied; IDs must come from this credential's own query, list or claim results within its granted libraries")

// Never return the matched error: even approved sentinels may wrap private details.
func publicMCPToolError(err error, invalid, unavailable string) error {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, delegated.ErrDenied):
		return errMCPDenied
	case errors.Is(err, delegated.ErrInvalid):
		return errors.New(invalid)
	default:
		return errors.New(unavailable)
	}
}
