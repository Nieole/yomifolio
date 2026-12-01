package metadata

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"strings"
)

// LLMFailure is why an LLM request failed, as far as the service's answer, or its silence, tells.
type LLMFailure string

const (
	// LLMFailureAuth is the service refusing the credentials (401, 403).
	LLMFailureAuth LLMFailure = "auth"
	// LLMFailureModelNotFound is the service saying it has no such model.
	LLMFailureModelNotFound LLMFailure = "model_not_found"
	// LLMFailureUnreachable is no answer at all: refused connection, unknown host, timeout.
	LLMFailureUnreachable LLMFailure = "unreachable"
	// LLMFailureUpstream is any other error status, or a success the provider cannot read.
	LLMFailureUpstream LLMFailure = "upstream_error"
	// LLMFailureUnknown is a failure none of the above describes.
	LLMFailureUnknown LLMFailure = "unknown"
)

// LLMStatusError is an LLM service answering a status other than 200. Body is already truncated.
type LLMStatusError struct {
	Provider string
	Status   int
	Body     string
}

func (e *LLMStatusError) Error() string {
	return fmt.Sprintf("%s: API returned status %d: %s", e.Provider, e.Status, e.Body)
}

// ErrLLMMalformedResponse marks an LLM answer with a success status that is not the provider's
// response: not its JSON, or without the text it carries.
var ErrLLMMalformedResponse = errors.New("malformed LLM response")

// malformedLLMResponse marks err as an ErrLLMMalformedResponse, its text unchanged.
func malformedLLMResponse(err error) error { return malformedResponse{err} }

type malformedResponse struct{ err error }

func (e malformedResponse) Error() string   { return e.err.Error() }
func (e malformedResponse) Unwrap() []error { return []error{e.err, ErrLLMMalformedResponse} }

// LLMFailureOf classifies an error an LLM provider returned.
func LLMFailureOf(err error) LLMFailure {
	var status *LLMStatusError
	switch {
	case errors.As(err, &status):
		switch {
		case status.Status == http.StatusUnauthorized || status.Status == http.StatusForbidden:
			return LLMFailureAuth
		case (status.Status == http.StatusNotFound || status.Status == http.StatusBadRequest) && namesMissingModel(status.Body):
			return LLMFailureModelNotFound
		default:
			return LLMFailureUpstream
		}
	case errors.Is(err, ErrLLMMalformedResponse):
		return LLMFailureUpstream
	}
	var transport net.Error
	if errors.As(err, &transport) || errors.Is(err, context.DeadlineExceeded) {
		return LLMFailureUnreachable
	}
	return LLMFailureUnknown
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
