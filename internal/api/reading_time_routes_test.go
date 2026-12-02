package api

import (
	"context"
	"errors"
	"net/http"
	"reflect"
	"strconv"
	"testing"

	"yomifolio/internal/database"
	"yomifolio/internal/reading"
)

// readingTimePath is the beacon route that adds active reading seconds to book.
func readingTimePath(bookID int64) string {
	return "/api/books/" + strconv.FormatInt(bookID, 10) + "/reading-time"
}

// withoutCSRF returns the session sending no CSRF token, as navigator.sendBeacon sends its reports.
func (s *routeSession) withoutCSRF() *routeSession {
	out := *s
	out.csrf = ""
	return &out
}

// readingSecondsOf is the session reader's total reading time as the stats page reads it.
func readingSecondsOf(t *testing.T, session *routeSession) float64 {
	t.Helper()
	answer := answerOf(t, session.call(http.MethodGet, "/api/stats/reading-time", nil, http.StatusOK, nil))
	total, _ := answer["total_seconds"].(float64)
	return total
}

func TestReadingTimeBeaconNeedsASessionButNoCSRFToken(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, _, book := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "book.cbz", 10)
	server := newRouteServer(t, c)
	session, _ := readerAt(t, server, store, "reader")
	beacon := session.withoutCSRF()

	anonymous := &routeSession{t: t, base: server.srv.URL, client: &http.Client{}}
	if resp, body := anonymous.do(http.MethodPost, readingTimePath(book.ID), "", map[string]int{"seconds": 30}); resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("a report without a session answered %d %s, want 401", resp.StatusCode, body)
	}
	answer := answerOf(t, beacon.call(http.MethodPost, readingTimePath(book.ID), map[string]int{"seconds": 45}, http.StatusOK, nil))
	if want := map[string]any{"status": "ok"}; !reflect.DeepEqual(answer, want) {
		t.Fatalf("the beacon answered %v, want %v", answer, want)
	}
	if got := readingSecondsOf(t, session); got != 45 {
		t.Fatalf("the reader's time is %v seconds, want the 45 the beacon reported", got)
	}
	if resp, body := beacon.do(http.MethodPost, progressPath(book.ID), "", map[string]int{"page": 3}); resp.StatusCode != http.StatusForbidden {
		t.Fatalf("a progress report without a CSRF token answered %d %s, want 403: only the beacon is exempt", resp.StatusCode, body)
	}
}

func TestReadingTimeReportsAddUpToTheReadersTime(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, _, book := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "book.cbz", 10)
	server := newRouteServer(t, c)
	reader, _ := readerAt(t, server, store, "reader")
	other, _ := readerAt(t, server, store, "other")

	reader.call(http.MethodPost, readingTimePath(book.ID), map[string]int{"seconds": 30}, http.StatusOK, nil)
	reader.call(http.MethodPost, readingTimePath(book.ID), map[string]int{"seconds": 0}, http.StatusOK, nil)
	reader.call(http.MethodPost, "/api/books/999999/reading-time", map[string]int{"seconds": 50}, http.StatusOK, nil)
	if got := readingSecondsOf(t, reader); got != 30 {
		t.Fatalf("after 30 seconds, an empty report and a report on a missing book the reader has %v seconds, want 30", got)
	}
	reader.call(http.MethodPost, readingTimePath(book.ID), map[string]int{"seconds": 99999}, http.StatusOK, nil)
	if got := readingSecondsOf(t, reader); got != 30+3600 {
		t.Fatalf("one report adds at most an hour: the reader has %v seconds, want %d", got, 30+3600)
	}
	if got := readingSecondsOf(t, other); got != 0 {
		t.Fatalf("another reader has %v seconds of this reader's time", got)
	}
}

func TestReadingTimeRefusals(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, _, book := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "book.cbz", 10)
	session, _ := readerAt(t, newRouteServer(t, c), store, "reader")
	cases := []struct {
		name, path string
		body       any
		status     int
		code       string
		zh, en     string
	}{
		{"a book ID that is not a number", "/api/books/abc/reading-time", map[string]int{"seconds": 30}, http.StatusBadRequest, "invalid_id", "参数无效：ID 不是有效的编号。", "Invalid parameter: the ID is not a valid number."},
		{"a book ID that is not positive", "/api/books/0/reading-time", map[string]int{"seconds": 30}, http.StatusBadRequest, "invalid_id", "参数无效：ID 不是有效的编号。", "Invalid parameter: the ID is not a valid number."},
		{"a body that is not JSON", readingTimePath(book.ID), "not json", http.StatusBadRequest, "invalid_body", "参数无效：请求内容的格式不对。", "Invalid parameter: the request body is malformed."},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			answer := session.refused(http.MethodPost, tc.path, tc.body, tc.status, tc.code)
			if answer.ZH != tc.zh || answer.EN != tc.en {
				t.Fatalf("messages zh=%q en=%q, want %q and %q", answer.ZH, answer.EN, tc.zh, tc.en)
			}
		})
	}
	if got := readingSecondsOf(t, session); got != 0 {
		t.Fatalf("refused reports recorded %v seconds", got)
	}
}

// failedTimeStore cannot keep reading time.
type failedTimeStore struct{ database.Store }

func (failedTimeStore) AccumulateReadingTimeForBook(context.Context, int64, int64, int64, string) error {
	return errors.New("reading time unavailable")
}

func TestReadingTimeThatCannotBeKeptIsAnInternalFailure(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, _, book := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "book.cbz", 10)
	c.reader.positions = reading.New(failedTimeStore{store}, nil)
	session, _ := readerAt(t, newRouteServer(t, c), store, "reader")
	answer := session.refused(http.MethodPost, readingTimePath(book.ID), map[string]int{"seconds": 30}, http.StatusInternalServerError, "internal")
	if _, leaked := answer.Body["error"]; leaked {
		t.Fatalf("an unnamed failure answered its text: %v", answer.Body)
	}
}
