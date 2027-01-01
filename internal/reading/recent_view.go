package reading

import (
	"context"

	"yomifolio/internal/database"
)

// RecentBooksView binds a batch of recent book projections to its reader.
type RecentBooksView struct {
	Subject Subject
	Items   []database.GetRecentReadAllRow
}

// RecentBooks keeps the subject selection inside the complete recent-reading query.
func RecentBooks(ctx context.Context, store RecentStore, subject Subject, limit int64) (RecentBooksView, error) {
	if err := subject.validate(); err != nil {
		return RecentBooksView{}, err
	}
	var items []database.GetRecentReadAllRow
	var err error
	if subject.userID > 0 {
		items, err = store.GetUserRecentReadAll(ctx, subject.userID, limit)
	} else {
		items, err = store.GetRecentReadAll(ctx, limit)
	}
	if err != nil {
		return RecentBooksView{}, err
	}
	return RecentBooksView{Subject: subject, Items: items}, nil
}

type ContinuationStore interface {
	GetUserContinuations(context.Context, int64, int64) ([]database.GetRecentReadAllRow, error)
}

// Continuations excludes finished titles and preserves the target book's own position.
func Continuations(ctx context.Context, store ContinuationStore, subject Subject, limit int64) (RecentBooksView, error) {
	uid, err := subject.UserID()
	if err != nil {
		return RecentBooksView{}, err
	}
	items, err := store.GetUserContinuations(ctx, uid, limit)
	if err != nil {
		return RecentBooksView{}, err
	}
	return RecentBooksView{Subject: subject, Items: items}, nil
}
