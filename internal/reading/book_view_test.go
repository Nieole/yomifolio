package reading_test

import (
	"context"
	"errors"
	"testing"
	"time"
	"yomifolio/internal/database"

	"yomifolio/internal/reading"
)

func TestBookViewRequiresExplicitValidSubject(t *testing.T) {
	store, uid, bid := positionFixture(t)
	queries := reading.NewQueries(store)
	if _, err := queries.BookView(context.Background(), reading.Subject{}, bid); !errors.Is(err, reading.ErrInvalidSubject) {
		t.Fatalf("zero subject must be rejected: %v", err)
	}
	for _, id := range []int64{-1, 0} {
		if _, err := reading.UserSubject(id); !errors.Is(err, reading.ErrInvalidSubject) {
			t.Fatalf("user %d must not become anonymous: %v", id, err)
		}
	}
	subject, err := reading.UserSubject(uid)
	if err != nil {
		t.Fatal(err)
	}
	view, err := queries.BookView(context.Background(), subject, bid)
	if err != nil {
		t.Fatal(err)
	}
	if view.Subject != subject || view.Facts.ID != bid || view.Facts.PageCount != 20 || view.State.IsRead || view.State.LastReadPage.Valid {
		t.Fatalf("view=%+v", view)
	}
}

func TestBoundBookViewsKeepSubjectFactsNavigationAndUnknownCompletion(t *testing.T) {
	store, uid, bid := positionFixture(t)
	ctx := context.Background()
	first, err := store.GetBook(ctx, bid)
	if err != nil {
		t.Fatal(err)
	}
	second, err := store.CreateBook(ctx, database.CreateBookParams{Name: "second", Path: first.Path + "2", LibraryID: first.LibraryID, SeriesID: first.SeriesID, FileModifiedAt: time.Now()})
	if err != nil {
		t.Fatal(err)
	}
	other, err := store.CreateUser(ctx, database.CreateUserParams{Username: "other", PasswordHash: "x", Role: "regular"})
	if err != nil {
		t.Fatal(err)
	}
	at := time.Date(2026, 10, 26, 10, 0, 0, 0, time.UTC)
	service := reading.New(store, nil)
	if _, err := service.MarkSeries(ctx, reading.MarkSeriesInput{SeriesIDs: []int64{first.SeriesID}, IsRead: true, OccurredAt: &at}); err != nil {
		t.Fatal(err)
	}
	subject, _ := reading.UserSubject(uid)
	otherSubject, _ := reading.UserSubject(other.ID)
	queries := reading.NewQueries(store)
	for _, sub := range []reading.Subject{subject, otherSubject, reading.AnonymousSubject()} {
		view, err := queries.SeriesBooks(ctx, sub, first.SeriesID)
		if err != nil {
			t.Fatal(err)
		}
		if len(view.Books) != 2 || view.Books[0].Facts.ID != bid || view.Books[1].Facts.ID != second.ID {
			t.Fatalf("order=%+v", view)
		}
		unknown, err := queries.AdjacentView(ctx, sub, bid, true)
		if err != nil {
			t.Fatal(err)
		}
		prev, err := queries.AdjacentView(ctx, sub, second.ID, false)
		if err != nil {
			t.Fatal(err)
		}
		if unknown.Subject != sub || unknown.Facts.ID != second.ID || unknown.Facts.PageCount != 0 || unknown.State.LastReadPage.Valid || prev.Facts.ID != bid {
			t.Fatalf("next=%+v prev=%+v", unknown, prev)
		}
		wantComplete := sub == reading.AnonymousSubject()
		if unknown.State.IsRead != wantComplete || (view.Continue.NextUnreadBookID == 0) != wantComplete || (view.Continue.ReadBooks == 2) != wantComplete {
			t.Fatalf("subject=%+v view=%+v", sub, view)
		}
	}
	for i, page := range []int64{12, 3} {
		when := at.Add(time.Duration(i+1) * time.Hour)
		if _, err := service.RecordPosition(ctx, reading.Position{UserID: uid, BookID: bid, Page: page, OccurredAt: &when}); err != nil {
			t.Fatal(err)
		}
	}
	view, err := queries.BookView(ctx, subject, bid)
	if err != nil || view.State.LastReadPage.Int64 != 3 || view.State.IsRead {
		t.Fatalf("backward=%+v err=%v", view, err)
	}
	series, err := queries.SeriesBooks(ctx, subject, first.SeriesID)
	if err != nil || series.Continue.ReadPages != 3 || series.Continue.LastReadPage != 3 {
		t.Fatalf("series=%+v err=%v", series, err)
	}
	otherView, err := queries.BookView(ctx, otherSubject, bid)
	if err != nil || otherView.Facts != view.Facts || otherView.State.LastReadPage.Valid {
		t.Fatalf("other=%+v err=%v", otherView, err)
	}
}

func TestSeriesBooksFollowsPersistedBookSortModeAndManualOrder(t *testing.T) {
	store, uid, bid := positionFixture(t)
	ctx := context.Background()
	first, err := store.GetBook(ctx, bid)
	if err != nil {
		t.Fatal(err)
	}

	base := time.Date(2026, 2, 1, 0, 0, 0, 0, time.UTC)
	// Update initial fixture book to be a known filename and mtime.
	if _, err := store.DB().ExecContext(ctx,
		`UPDATE books SET name = '第10话.cbz', title = '第10话', file_modified_at = ? WHERE id = ?`,
		base.Add(1*time.Hour), first.ID); err != nil {
		t.Fatalf("update first book: %v", err)
	}
	ch2, err := store.CreateBook(ctx, database.CreateBookParams{
		Name: "第2话.cbz", Path: first.Path + "_2", LibraryID: first.LibraryID, SeriesID: first.SeriesID,
		PageCount: 10, FileModifiedAt: base.Add(3 * time.Hour),
	})
	if err != nil {
		t.Fatal(err)
	}
	alpha, err := store.CreateBook(ctx, database.CreateBookParams{
		Name: "aaa 第99话.cbz", Path: first.Path + "_a", LibraryID: first.LibraryID, SeriesID: first.SeriesID,
		PageCount: 10, FileModifiedAt: base.Add(2 * time.Hour),
	})
	if err != nil {
		t.Fatal(err)
	}

	sub, err := reading.UserSubject(uid)
	if err != nil {
		t.Fatal(err)
	}
	queries := reading.NewQueries(store)

	assertOrder := func(mode string, want []int64) {
		t.Helper()
		view, err := queries.SeriesBooks(ctx, sub, first.SeriesID)
		if err != nil {
			t.Fatalf("mode %s SeriesBooks: %v", mode, err)
		}
		if len(view.Books) != len(want) {
			t.Fatalf("mode %s: got %d books, want %d", mode, len(view.Books), len(want))
		}
		for i, id := range want {
			if view.Books[i].Facts.ID != id {
				t.Fatalf("mode %s: position %d = %d, want %d (full=%v)", mode, i, view.Books[i].Facts.ID, id, want)
			}
		}
		if view.Continue.NextUnreadBookID != want[0] {
			t.Fatalf("mode %s: NextUnreadBookID = %d, want %d", mode, view.Continue.NextUnreadBookID, want[0])
		}
		next, err := queries.AdjacentView(ctx, sub, want[0], true)
		if err != nil || next.Facts.ID != want[1] {
			t.Fatalf("mode %s: AdjacentView(next) = %+v err=%v, want %d", mode, next.Facts.ID, err, want[1])
		}
	}

	// Default auto: ch2 (2) -> first (10) -> alpha (99)
	assertOrder("auto", []int64{ch2.ID, first.ID, alpha.ID})

	// natural: aaa 第99话 -> 第2话 -> 第10话
	if _, err := store.DB().ExecContext(ctx, `UPDATE series SET book_sort_mode = 'natural' WHERE id = ?`, first.SeriesID); err != nil {
		t.Fatal(err)
	}
	assertOrder("natural", []int64{alpha.ID, ch2.ID, first.ID})

	// modified_at: first (+1h) -> alpha (+2h) -> ch2 (+3h)
	if _, err := store.DB().ExecContext(ctx, `UPDATE series SET book_sort_mode = 'modified_at' WHERE id = ?`, first.SeriesID); err != nil {
		t.Fatal(err)
	}
	assertOrder("modified_at", []int64{first.ID, alpha.ID, ch2.ID})

	// manual: assign manual_order=10 to alpha, leave ch2 & first NULL (trailing in auto: ch2 -> first)
	if _, err := store.DB().ExecContext(ctx, `UPDATE series SET book_sort_mode = 'manual' WHERE id = ?`, first.SeriesID); err != nil {
		t.Fatal(err)
	}
	if _, err := store.DB().ExecContext(ctx, `UPDATE books SET manual_order = 10 WHERE id = ?`, alpha.ID); err != nil {
		t.Fatal(err)
	}
	assertOrder("manual", []int64{alpha.ID, ch2.ID, first.ID})
}
