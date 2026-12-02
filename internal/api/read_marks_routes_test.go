package api

import (
	"fmt"
	"net/http"
	"reflect"
	"testing"
)

func TestReadMarksAnswerTheBooksTheyCommitted(t *testing.T) {
	c, store, _, rootDir := newTestController(t)
	lib, series, bookA := seedBookFixture(t, store, rootDir, "Lib", "Series", "01.cbz", 8)
	bookB := seedBookInSeries(t, store, series, lib.ID, "02.cbz", 12)
	session, user := readerAt(t, newRouteServer(t, c), store, "reader")
	mark := map[string]any{"book_ids": []int64{bookA.ID, bookB.ID}, "is_read": true, "occurred_at": "2026-10-20T10:00:00Z", "operation_id": "read-both"}

	first := answerOf(t, session.call(http.MethodPost, "/api/books/bulk-progress", mark, http.StatusOK, nil))
	want := map[string]any{"updated": float64(2), "committed_book_ids": []any{float64(bookA.ID), float64(bookB.ID)}, "warnings": float64(0)}
	if !reflect.DeepEqual(first, want) {
		t.Fatalf("marking read answered %v, want %v", first, want)
	}
	if a, b := positionOf(t, store, user, bookA.ID).LastReadPage, positionOf(t, store, user, bookB.ID).LastReadPage; a.Int64 != 8 || b.Int64 != 12 {
		t.Fatalf("read pages a=%+v b=%+v, want 8 and 12", a, b)
	}

	replay := answerOf(t, session.call(http.MethodPost, "/api/books/bulk-progress", mark, http.StatusOK, nil))
	if want := map[string]any{"updated": float64(0), "committed_book_ids": []any{}, "warnings": float64(0)}; !reflect.DeepEqual(replay, want) {
		t.Fatalf("a replayed mark answered %v, want %v", replay, want)
	}
	nothing := answerOf(t, session.call(http.MethodPost, "/api/books/bulk-progress", map[string]any{"book_ids": []int64{}, "is_read": true}, http.StatusOK, nil))
	if want := map[string]any{"updated": float64(0), "committed_book_ids": []any{}, "warnings": float64(0)}; !reflect.DeepEqual(nothing, want) {
		t.Fatalf("an empty mark answered %v, want %v", nothing, want)
	}

	session.call(http.MethodPost, "/api/books/bulk-progress", map[string]any{"book_ids": []int64{bookA.ID}, "is_read": false}, http.StatusOK, nil)
	if a, b := positionOf(t, store, user, bookA.ID).LastReadPage, positionOf(t, store, user, bookB.ID).LastReadPage; a.Valid || b.Int64 != 12 {
		t.Fatalf("marking one book unread left pages a=%+v b=%+v, want none and 12", a, b)
	}
}

func TestSeriesReadMarksMarkEveryBookOfTheSeries(t *testing.T) {
	c, store, _, rootDir := newTestController(t)
	lib, series, bookA := seedBookFixture(t, store, rootDir, "Lib", "Series", "01.cbz", 8)
	bookB := seedBookInSeries(t, store, series, lib.ID, "02.cbz", 12)
	session, user := readerAt(t, newRouteServer(t, c), store, "reader")

	read := answerOf(t, session.call(http.MethodPost, "/api/series/bulk-progress", map[string]any{"series_ids": []int64{series.ID}, "is_read": true}, http.StatusOK, nil))
	want := map[string]any{"updated": float64(2), "committed_book_ids": []any{float64(bookA.ID), float64(bookB.ID)}, "warnings": float64(0)}
	if !reflect.DeepEqual(read, want) {
		t.Fatalf("marking the series read answered %v, want %v", read, want)
	}
	if a, b := positionOf(t, store, user, bookA.ID).LastReadPage, positionOf(t, store, user, bookB.ID).LastReadPage; a.Int64 != 8 || b.Int64 != 12 {
		t.Fatalf("read pages a=%+v b=%+v, want 8 and 12", a, b)
	}

	session.call(http.MethodPost, "/api/series/bulk-progress", map[string]any{"series_ids": []int64{series.ID}, "is_read": false}, http.StatusOK, nil)
	if a, b := positionOf(t, store, user, bookA.ID).LastReadPage, positionOf(t, store, user, bookB.ID).LastReadPage; a.Valid || b.Valid {
		t.Fatalf("marking the series unread kept pages a=%+v b=%+v", a, b)
	}
	nothing := answerOf(t, session.call(http.MethodPost, "/api/series/bulk-progress", map[string]any{"series_ids": []int64{}, "is_read": true}, http.StatusOK, nil))
	if want := map[string]any{"updated": float64(0), "committed_book_ids": []any{}, "warnings": float64(0)}; !reflect.DeepEqual(nothing, want) {
		t.Fatalf("an empty series mark answered %v, want %v", nothing, want)
	}
}

func TestReadMarksOverTheLimitAreRefused(t *testing.T) {
	c, store, _, _ := newTestController(t)
	session, _ := readerAt(t, newRouteServer(t, c), store, "reader")
	ids := make([]int64, 2001)
	for i := range ids {
		ids[i] = int64(i + 1)
	}
	answer := session.refused(http.MethodPost, "/api/series/bulk-progress", map[string]any{"series_ids": ids, "is_read": true}, http.StatusBadRequest, "read_marks_over_limit")
	if answer.ZH != "一次最多标记 20000 本书或 2000 个系列。" || answer.EN != "Mark at most 20000 books or 2000 series at a time." {
		t.Fatalf("messages zh=%q en=%q", answer.ZH, answer.EN)
	}
}

// TestReadMarksThatFailPartWayNameTheCommittedBooks: marks commit in batches of 500, so a later batch
// that fails leaves the earlier ones written; the refusal names the books that are.
func TestReadMarksThatFailPartWayNameTheCommittedBooks(t *testing.T) {
	c, store, _, rootDir := newTestController(t)
	lib, series, early := seedBookFixture(t, store, rootDir, "Lib", "Series", "01.cbz", 8)
	late := seedBookInSeries(t, store, series, lib.ID, "02.cbz", 12)
	session, user := readerAt(t, newRouteServer(t, c), store, "reader")
	// The first batch holds early and 499 IDs of no book; late opens the second batch, which fails.
	ids := []int64{early.ID}
	for i := int64(1); len(ids) < 500; i++ {
		ids = append(ids, 1_000_000+i)
	}
	ids = append(ids, late.ID)
	if _, err := store.DB().Exec(fmt.Sprintf(`CREATE TRIGGER fail_later_mark BEFORE INSERT ON reading_position_basis WHEN NEW.book_id=%d BEGIN SELECT RAISE(ABORT,'later batch unavailable'); END`, late.ID)); err != nil {
		t.Fatal(err)
	}

	answer := session.refused(http.MethodPost, "/api/books/bulk-progress", map[string]any{"book_ids": ids, "is_read": true}, http.StatusInternalServerError, "read_marks_incomplete")
	if want := []any{float64(early.ID)}; !reflect.DeepEqual(answer.Body["committed_book_ids"], want) {
		t.Fatalf("committed_book_ids=%v, want %v (answer %v)", answer.Body["committed_book_ids"], want, answer.Body)
	}
	if answer.ZH != "标记阅读状态没有全部完成：列出的书已经标好，其余的请重试。" || answer.EN != "Marking the read state did not finish: the listed books are marked; try again for the rest." {
		t.Fatalf("messages zh=%q en=%q", answer.ZH, answer.EN)
	}
	if got := positionOf(t, store, user, early.ID).LastReadPage; got.Int64 != 8 {
		t.Fatalf("the committed book's page %+v, want 8", got)
	}
	if got := positionOf(t, store, user, late.ID).LastReadPage; got.Valid {
		t.Fatalf("the failed batch's book kept page %+v", got)
	}
}
