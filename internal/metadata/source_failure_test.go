// 钉住来源失败的归类：LLM 与目录型来源走同一张表，状态码、连不上、读不懂的答复各归一类；
// 目录型来源确实把失败交成这几种可归类的错误，而不是只剩一句拼好的字符串。

package metadata

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"syscall"
	"testing"
	"time"
)

func TestSourceFailureOfClassifiesWhatTheSourceAnsweredOrDidNot(t *testing.T) {
	for _, tc := range []struct {
		name string
		err  error
		want SourceFailure
	}{
		{"refused credentials", &StatusError{Provider: "bangumi", Status: http.StatusUnauthorized}, SourceFailureAuth},
		{"forbidden", fmt.Errorf("wrapped: %w", &StatusError{Provider: "comicvine", Status: http.StatusForbidden}), SourceFailureAuth},
		{"missing credentials", fmt.Errorf("myanimelist: %w", ErrCredentialsMissing), SourceFailureAuth},
		{"rate limited", &StatusError{Provider: "anilist", Status: http.StatusTooManyRequests}, SourceFailureRateLimited},
		{"no such model", &StatusError{Provider: "ollama", Status: http.StatusNotFound, Body: `{"error":"model \"x\" not found"}`}, SourceFailureModelNotFound},
		{"a 404 about something else", &StatusError{Provider: "mangadex", Status: http.StatusNotFound, Body: "no route"}, SourceFailureUpstream},
		{"server error", &StatusError{Provider: "mangadex", Status: http.StatusBadGateway}, SourceFailureUpstream},
		{"unreadable answer", malformedAnswer(errors.New("bangumi: failed to decode response")), SourceFailureUpstream},
		{"refused connection", &net.OpError{Op: "dial", Net: "tcp", Err: syscall.ECONNREFUSED}, SourceFailureUnreachable},
		{"timed out", fmt.Errorf("anilist: %w", context.DeadlineExceeded), SourceFailureUnreachable},
		{"anything else", errors.New("kaboom"), SourceFailureUnknown},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := SourceFailureOf(tc.err); got != tc.want {
				t.Fatalf("SourceFailureOf(%v) = %q, want %q", tc.err, got, tc.want)
			}
		})
	}
}

// answeringTransport answers every request with status and body.
type answeringTransport struct {
	status int
	body   string
}

func (t answeringTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	return &http.Response{StatusCode: t.status, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(t.body)), Request: req}, nil
}

// catalogueSearchers builds each catalogue source over rt, credentials set where one needs them.
func catalogueSearchers(rt http.RoundTripper) map[string]Searcher {
	client := &http.Client{Transport: rt, Timeout: 5 * time.Second}
	bangumi, anilist, mangadex := NewBangumiProvider(), NewAniListProvider(), NewMangaDexProvider()
	mal, comicvine := NewMyAnimeListProvider("client-id"), NewComicVineProvider("api-key")
	bangumi.httpClient, anilist.httpClient, mangadex.httpClient, mal.httpClient, comicvine.httpClient = client, client, client, client, client
	return map[string]Searcher{"bangumi": bangumi, "anilist": anilist, "mangadex": mangadex, "myanimelist": mal, "comicvine": comicvine}
}

func TestCatalogueSourcesHandOverFailuresThatClassify(t *testing.T) {
	for _, tc := range []struct {
		name   string
		answer answeringTransport
		want   SourceFailure
	}{
		{"a refused key", answeringTransport{status: http.StatusUnauthorized, body: "bad key"}, SourceFailureAuth},
		{"an error status", answeringTransport{status: http.StatusNotFound, body: "gone"}, SourceFailureUpstream},
		{"an unreadable success", answeringTransport{status: http.StatusOK, body: "<html>maintenance</html>"}, SourceFailureUpstream},
	} {
		for name, source := range catalogueSearchers(tc.answer) {
			t.Run(tc.name+"/"+name, func(t *testing.T) {
				_, _, err := source.SearchMetadata(context.Background(), "One Piece", 1, 0)
				if got := SourceFailureOf(err); got != tc.want {
					t.Fatalf("%s answered %v, classified %q, want %q", name, err, got, tc.want)
				}
			})
		}
	}
}

// TestComicVineFailuresInAnOKAnswerClassifyAsTheirStatus: Comic Vine answers 200 for a dead key or
// an exhausted quota and names the failure in the body.
func TestComicVineFailuresInAnOKAnswerClassifyAsTheirStatus(t *testing.T) {
	for body, want := range map[string]SourceFailure{
		`{"error":"Invalid API Key","results":[]}`:     SourceFailureAuth,
		`{"error":"Rate limit exceeded","results":[]}`: SourceFailureRateLimited,
		`{"error":"Filter Error","results":[]}`:        SourceFailureUpstream,
	} {
		_, _, err := catalogueSearchers(answeringTransport{status: http.StatusOK, body: body})["comicvine"].SearchMetadata(context.Background(), "Saga", 1, 0)
		if got := SourceFailureOf(err); got != want {
			t.Fatalf("%s answered %v, classified %q, want %q", body, err, got, want)
		}
	}
}

func TestACatalogueSourceWithoutItsCredentialIsAnAuthFailure(t *testing.T) {
	for name, source := range map[string]Searcher{"myanimelist": NewMyAnimeListProvider(""), "comicvine": NewComicVineProvider("")} {
		_, _, err := source.SearchMetadata(context.Background(), "One Piece", 1, 0)
		if got := SourceFailureOf(err); got != SourceFailureAuth {
			t.Fatalf("%s without its credential answered %v, classified %q", name, err, got)
		}
	}
}
