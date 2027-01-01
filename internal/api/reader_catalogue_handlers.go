package api

import (
	"net/http"
)

// getBookInfo answers the book the reader opens, with this reader's position in it.
func (c *ReaderHTTP) getBookInfo(r *http.Request) (BookView, error) {
	bookID, err := parseID(r, "bookId")
	if err != nil {
		return BookView{}, err
	}
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return BookView{}, err
	}
	book, err := c.books.BookView(r.Context(), subject, bookID)
	if err != nil {
		return BookView{}, err
	}
	return bookViewOf(book), nil
}

// getSeriesContext answers the series page's and the reader's whole view of one series.
func (c *ReaderHTTP) getSeriesContext(r *http.Request) (SeriesContextResponse, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return SeriesContextResponse{}, err
	}
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return SeriesContextResponse{}, err
	}
	out, err := c.context.Load(r.Context(), subject, seriesID)
	if err != nil {
		return SeriesContextResponse{}, err
	}
	failedTasks, err := c.failedRuns(r.Context(), out.FailedRuns)
	if err != nil {
		return SeriesContextResponse{}, err
	}
	result := seriesContextOf(out, failedTasks)
	result.Series.PersonalFavorite, err = c.favorites.PersonalFavorite(r.Context(), c.currentUserID(r), seriesID)
	return result, err
}
