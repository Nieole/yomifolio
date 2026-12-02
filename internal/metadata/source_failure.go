package metadata

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"strings"
)

// SourceFailure is why a request to a metadata source failed, an LLM or a catalogue source, as far as
// its answer, or its silence, tells.
type SourceFailure string

const (
	// SourceFailureAuth is the source refusing the credentials (401, 403), or a source that needs one
	// configured without it.
	SourceFailureAuth SourceFailure = "auth"
	// SourceFailureModelNotFound is an LLM service saying it has no such model.
	SourceFailureModelNotFound SourceFailure = "model_not_found"
	// SourceFailureUnreachable is no answer at all: refused connection, unknown host, timeout.
	SourceFailureUnreachable SourceFailure = "unreachable"
	// SourceFailureRateLimited is the source still answering 429 after the retries it allowed.
	SourceFailureRateLimited SourceFailure = "rate_limited"
	// SourceFailureUpstream is any other error status, or a success the provider cannot read.
	SourceFailureUpstream SourceFailure = "upstream_error"
	// SourceFailureUnknown is a failure none of the above describes.
	SourceFailureUnknown SourceFailure = "unknown"
)

// StatusError is a source answering a status other than 200. Body is already truncated and has the
// source's credential redacted.
type StatusError struct {
	Provider string
	Status   int
	Body     string
}

func (e *StatusError) Error() string {
	return fmt.Sprintf("%s: API returned status %d: %s", e.Provider, e.Status, e.Body)
}

// ErrMalformedResponse marks an answer with a success status that is not a usable result: not the
// provider's JSON, without the text it carries, or an error the source reports inside it.
var ErrMalformedResponse = errors.New("malformed source response")

// ErrCredentialsMissing marks a source that needs a credential the configuration lacks; it reads as
// the tail of "<source>: <credential> not configured".
var ErrCredentialsMissing = errors.New("not configured")

// malformedAnswer marks err as an ErrMalformedResponse, its text unchanged.
func malformedAnswer(err error) error { return malformedResponse{err} }

type malformedResponse struct{ err error }

func (e malformedResponse) Error() string   { return e.err.Error() }
func (e malformedResponse) Unwrap() []error { return []error{e.err, ErrMalformedResponse} }

// SourceFailureOf classifies an error a metadata source returned.
func SourceFailureOf(err error) SourceFailure {
	var status *StatusError
	switch {
	case errors.As(err, &status):
		switch {
		case status.Status == http.StatusUnauthorized || status.Status == http.StatusForbidden:
			return SourceFailureAuth
		case status.Status == http.StatusTooManyRequests:
			return SourceFailureRateLimited
		case (status.Status == http.StatusNotFound || status.Status == http.StatusBadRequest) && namesMissingModel(status.Body):
			return SourceFailureModelNotFound
		default:
			return SourceFailureUpstream
		}
	case errors.Is(err, ErrCredentialsMissing):
		return SourceFailureAuth
	case errors.Is(err, ErrMalformedResponse):
		return SourceFailureUpstream
	}
	var transport net.Error
	if errors.As(err, &transport) || errors.Is(err, context.DeadlineExceeded) {
		return SourceFailureUnreachable
	}
	return SourceFailureUnknown
}

// namesMissingModel reports whether an error body says the requested model does not exist, as Ollama
// ("model \"x\" not found") and OpenAI-compatible services ("model_not_found", "does not exist") put it.
func namesMissingModel(body string) bool {
	body = strings.ToLower(body)
	if !strings.Contains(body, "model") {
		return false
	}
	for _, phrase := range []string{"not found", "does not exist", "model_not_found"} {
		if strings.Contains(body, phrase) {
			return true
		}
	}
	return false
}
