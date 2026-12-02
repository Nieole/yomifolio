package api

import (
	"database/sql"
	"errors"
	"net/http"
	"time"

	"yomifolio/internal/reading"
)

// ReadingBookmark is one of the reader's bookmarks in a book: a note at a page.
type ReadingBookmark struct {
	ID        int64     `json:"id"`
	BookID    int64     `json:"book_id"`
	Page      int64     `json:"page"`
	Note      string    `json:"note"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

// UpsertReadingBookmarkRequest saves note at page; saving a page again replaces its note.
type UpsertReadingBookmarkRequest struct {
	Page int64  `json:"page"`
	Note string `json:"note"`
}

// BookmarkDeleted answers a deleted bookmark.
type BookmarkDeleted struct {
	BookmarkID int64 `json:"bookmark_id"`
}

func readingBookmarkOf(item reading.Bookmark) ReadingBookmark {
	return ReadingBookmark{ID: item.ID, BookID: item.BookID, Page: item.Page, Note: item.Note, CreatedAt: item.CreatedAt, UpdatedAt: item.UpdatedAt}
}

// bookmarkBookError names the book a bookmark use case could not find; any other failure to load it
// stays unnamed.
func bookmarkBookError(err error) error {
	if errors.Is(err, reading.ErrBookmarkBookUnavailable) && errors.Is(err, sql.ErrNoRows) {
		return errBookNotFound
	}
	return err
}

func (c *ReaderHTTP) listReadingBookmarks(r *http.Request) ([]ReadingBookmark, error) {
	bookID, err := parseID(r, "bookId")
	if err != nil {
		return nil, err
	}
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return nil, err
	}
	items, err := c.bookmarks.List(r.Context(), subject, bookID)
	if err != nil {
		return nil, bookmarkBookError(err)
	}
	out := make([]ReadingBookmark, 0, len(items))
	for _, item := range items {
		out = append(out, readingBookmarkOf(item))
	}
	return out, nil
}

func (c *ReaderHTTP) upsertReadingBookmark(r *http.Request, req UpsertReadingBookmarkRequest) (ReadingBookmark, error) {
	bookID, err := parseID(r, "bookId")
	if err != nil {
		return ReadingBookmark{}, err
	}
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return ReadingBookmark{}, err
	}
	item, err := c.bookmarks.Save(r.Context(), reading.BookmarkInput{Subject: subject, BookID: bookID, Page: req.Page, Note: req.Note})
	if err != nil {
		return ReadingBookmark{}, bookmarkBookError(err)
	}
	return readingBookmarkOf(item), nil
}

func (c *ReaderHTTP) deleteReadingBookmark(r *http.Request) (BookmarkDeleted, error) {
	bookID, err := parseID(r, "bookId")
	if err != nil {
		return BookmarkDeleted{}, err
	}
	bookmarkID, err := parseID(r, "bookmarkId")
	if err != nil {
		return BookmarkDeleted{}, err
	}
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return BookmarkDeleted{}, err
	}
	if err := c.bookmarks.Delete(r.Context(), subject, bookID, bookmarkID); err != nil {
		return BookmarkDeleted{}, err
	}
	return BookmarkDeleted{BookmarkID: bookmarkID}, nil
}
