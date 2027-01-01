package reading

import (
	"context"
	"database/sql"
	"time"
	"yomifolio/internal/database"
)

type HistoryQuery interface {
	HistoryPage(context.Context, int64, string, string, int, int) ([]database.HistoryRow, int, error)
}
type HistoryWriter interface {
	RemoveHistoryBook(context.Context, int64, int64, int64) error
}
type HistoryBook struct {
	ID     int64      `json:"id"`
	Name   string     `json:"name"`
	At     time.Time  `json:"at"`
	Read   *time.Time `json:"read"`
	Marked *time.Time `json:"marked"`
}
type HistorySeries struct {
	ID        int64         `json:"id"`
	Name      string        `json:"name"`
	Library   string        `json:"library"`
	Completed bool          `json:"completed"`
	Books     []HistoryBook `json:"books"`
}
type HistoryPage struct {
	Total int             `json:"total"`
	Items []HistorySeries `json:"items"`
}

func historyTime(ns sql.NullInt64) *time.Time {
	if !ns.Valid {
		return nil
	}
	at := time.Unix(0, ns.Int64).UTC()
	return &at
}

func History(ctx context.Context, store HistoryQuery, subject Subject, search, status string, limit, offset int) (HistoryPage, error) {
	uid, err := subject.UserID()
	if err != nil {
		return HistoryPage{}, err
	}
	rows, total, err := store.HistoryPage(ctx, uid, search, status, limit, offset)
	if err != nil {
		return HistoryPage{}, err
	}
	out := HistoryPage{Total: total, Items: []HistorySeries{}}
	for _, r := range rows {
		if len(out.Items) == 0 || out.Items[len(out.Items)-1].ID != r.SeriesID {
			out.Items = append(out.Items, HistorySeries{ID: r.SeriesID, Name: r.Series, Library: r.Library, Completed: r.Completed})
		}
		item := &out.Items[len(out.Items)-1]
		at := r.At.Time
		if basis := historyTime(r.Basis); basis != nil {
			at = *basis
		}
		item.Books = append(item.Books, HistoryBook{ID: r.BookID, Name: r.Book, At: at, Read: historyTime(r.Read), Marked: historyTime(r.Marked)})
	}
	return out, nil
}

func RemoveHistoryBook(ctx context.Context, store HistoryWriter, subject Subject, bookID int64) error {
	uid, err := subject.UserID()
	if err != nil {
		return err
	}
	return store.RemoveHistoryBook(ctx, uid, bookID, time.Now().UnixNano())
}
