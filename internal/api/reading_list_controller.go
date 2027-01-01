package api

import (
	"fmt"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"yomifolio/internal/database"
	"yomifolio/internal/organize"
)

func (c *organizationHTTP) webLists(r *http.Request) *organize.ReadingLists {
	u, _ := userFromContext(r.Context())
	return c.lists.ForReader(u.ID, u.IsAdmin())
}

func (c *organizationHTTP) mountReadingLists(r chi.Router) {
	r.Route("/reading-lists", func(r chi.Router) {
		refusals := readingListRefusals
		jsonRoute(r, http.MethodGet, "/", http.StatusOK, refusals, c.listReadingLists)
		jsonBodyRoute(r, http.MethodPost, "/", http.StatusCreated, refusals, c.createReadingList)
		jsonBodyRoute(r, http.MethodPut, "/{listId}", http.StatusOK, refusals, c.updateReadingList)
		jsonRoute(r, http.MethodDelete, "/{listId}", http.StatusOK, refusals, c.deleteReadingList)
		jsonRoute(r, http.MethodGet, "/{listId}/items", http.StatusOK, refusals, c.listReadingListItems)
		jsonBodyRoute(r, http.MethodPost, "/{listId}/items", http.StatusCreated, refusals, c.addReadingListItem)
		jsonBodyRoute(r, http.MethodPost, "/{listId}/items/reorder", http.StatusOK, refusals, c.reorderReadingListItems)
		jsonRoute(r, http.MethodDelete, "/{listId}/items/{itemId}", http.StatusOK, refusals, c.removeReadingListItem)
	})
}

// CreateReadingListRequest names a list and describes it; both are trimmed, and the name must remain.
type CreateReadingListRequest struct {
	Private     bool   `json:"private"`
	Name        string `json:"name"`
	Description string `json:"description"`
}

// AddReadingListItemRequest puts a series at the end of a list, or replaces the note of a series the
// list already holds.
type AddReadingListItemRequest struct {
	SeriesID int64  `json:"series_id"`
	Note     string `json:"note"`
}

// ReorderReadingListItemsRequest is a list's new order, first to last; members it leaves out keep
// their place.
type ReorderReadingListItemsRequest struct {
	ItemIDs []int64 `json:"item_ids"`
}

// ReadingListView is one reading list.
type ReadingListView struct {
	Private     bool      `json:"private"`
	ID          int64     `json:"id"`
	Name        string    `json:"name"`
	Description string    `json:"description"`
	SortOrder   int64     `json:"sort_order"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

// ReadingListSummary is a reading list as the index lists it, with how many series it holds.
type ReadingListSummary struct {
	ReadingListView
	ItemCount int64 `json:"item_count"`
}

// ReadingListMembership is one series' place in a list, as adding it left it.
type ReadingListMembership struct {
	ID            int64     `json:"id"`
	ReadingListID int64     `json:"reading_list_id"`
	SeriesID      int64     `json:"series_id"`
	SortOrder     int64     `json:"sort_order"`
	Note          string    `json:"note"`
	CreatedAt     time.Time `json:"created_at"`
	UpdatedAt     time.Time `json:"updated_at"`
}

// ReadingListItemView is one member of a list with its series and this reader's progress through it:
// next_book_id is the book to read next (0 for a series without books), read_books counts the books
// started and completed_books those finished.
type ReadingListItemView struct {
	ReadingListMembership
	SeriesName     string `json:"series_name"`
	SeriesTitle    string `json:"series_title"`
	BookCount      int64  `json:"book_count"`
	CoverPath      string `json:"cover_path"`
	NextBookID     int64  `json:"next_book_id"`
	ReadBooks      int64  `json:"read_books"`
	CompletedBooks int64  `json:"completed_books"`
	TotalBooks     int64  `json:"total_books"`
}

// ReadingListRef names the list a delete or a reorder acted on.
type ReadingListRef struct {
	ID int64 `json:"id"`
}

// ReadingListItemRef names the member a removal took out of its list.
type ReadingListItemRef struct {
	ID int64 `json:"id"`
}

// readingLists hands the reading lists to the OPDS and Mihon feeds.
func (c *organizationHTTP) readingLists() ReadingListsCapability { return c.lists }

func readingListViewOf(row database.ReadingList) ReadingListView {
	return ReadingListView{Private: row.OwnerID.Valid, ID: row.ID, Name: row.Name, Description: row.Description, SortOrder: row.SortOrder, CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt}
}

func readingListMembershipOf(row database.ReadingListItem) ReadingListMembership {
	return ReadingListMembership{ID: row.ID, ReadingListID: row.ReadingListID, SeriesID: row.SeriesID, SortOrder: row.SortOrder, Note: row.Note, CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt}
}

func readingListItemViewOf(item organize.ReadingListItem) ReadingListItemView {
	row := item.ListReadingListItemsRow
	return ReadingListItemView{
		ReadingListMembership: ReadingListMembership{ID: row.ID, ReadingListID: row.ReadingListID, SeriesID: row.SeriesID, SortOrder: row.SortOrder, Note: row.Note, CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt},
		SeriesName:            row.SeriesName, SeriesTitle: row.SeriesTitle, BookCount: row.BookCount, CoverPath: row.CoverPath, NextBookID: row.NextBookID,
		ReadBooks: item.ReadBooks, CompletedBooks: item.CompletedBooks, TotalBooks: item.TotalBooks,
	}
}

func (c *organizationHTTP) listReadingLists(r *http.Request) ([]ReadingListSummary, error) {
	rows, err := c.webLists(r).List(r.Context())
	if err != nil {
		return nil, err
	}
	out := make([]ReadingListSummary, 0, len(rows))
	for _, row := range rows {
		out = append(out, ReadingListSummary{
			ReadingListView: ReadingListView{Private: row.OwnerID.Valid, ID: row.ID, Name: row.Name, Description: row.Description, SortOrder: row.SortOrder, CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt},
			ItemCount:       row.ItemCount,
		})
	}
	return out, nil
}

func (c *organizationHTTP) createReadingList(r *http.Request, in CreateReadingListRequest) (ReadingListView, error) {
	lists := c.webLists(r)
	if in.Private {
		if _, ok := userFromContext(r.Context()); !ok {
			return ReadingListView{}, errLoginRequired
		}
		row, err := lists.CreatePrivate(r.Context(), in.Name, in.Description)
		return readingListViewOf(row), err
	}
	row, err := lists.Create(r.Context(), in.Name, in.Description)
	return readingListViewOf(row), err
}

func (c *organizationHTTP) updateReadingList(r *http.Request, in CreateReadingListRequest) (ReadingListView, error) {
	id, err := parseID(r, "listId")
	if err != nil {
		return ReadingListView{}, err
	}
	row, err := c.webLists(r).Update(r.Context(), id, in.Name, in.Description)
	return readingListViewOf(row), err
}

func (c *organizationHTTP) deleteReadingList(r *http.Request) (ReadingListRef, error) {
	id, err := parseID(r, "listId")
	if err != nil {
		return ReadingListRef{}, err
	}
	return ReadingListRef{ID: id}, c.webLists(r).Delete(r.Context(), id)
}

// listReadingListItems answers a list's members in order, with the signed-in reader's progress.
func (c *organizationHTTP) listReadingListItems(r *http.Request) ([]ReadingListItemView, error) {
	id, err := parseID(r, "listId")
	if err != nil {
		return nil, err
	}
	subject, err := c.currentReadingSubject(r)
	if err != nil {
		return nil, err
	}
	items, err := c.lists.Items(r.Context(), subject, id)
	if err != nil {
		return nil, err
	}
	out := make([]ReadingListItemView, 0, len(items))
	for _, item := range items {
		out = append(out, readingListItemViewOf(item))
	}
	return out, nil
}

func (c *organizationHTTP) addReadingListItem(r *http.Request, in AddReadingListItemRequest) (ReadingListMembership, error) {
	id, err := parseID(r, "listId")
	if err != nil {
		return ReadingListMembership{}, err
	}
	if in.SeriesID <= 0 {
		return ReadingListMembership{}, fmt.Errorf("%w: no series_id", errInvalidBody)
	}
	row, err := c.webLists(r).Add(r.Context(), id, in.SeriesID, in.Note)
	return readingListMembershipOf(row), err
}

func (c *organizationHTTP) removeReadingListItem(r *http.Request) (ReadingListItemRef, error) {
	id, err := parseID(r, "listId")
	if err != nil {
		return ReadingListItemRef{}, err
	}
	itemID, err := parseID(r, "itemId")
	if err != nil {
		return ReadingListItemRef{}, err
	}
	return ReadingListItemRef{ID: itemID}, c.webLists(r).Remove(r.Context(), id, itemID)
}

func (c *organizationHTTP) reorderReadingListItems(r *http.Request, in ReorderReadingListItemsRequest) (ReadingListRef, error) {
	id, err := parseID(r, "listId")
	if err != nil {
		return ReadingListRef{}, err
	}
	return ReadingListRef{ID: id}, c.webLists(r).Reorder(r.Context(), id, in.ItemIDs)
}
