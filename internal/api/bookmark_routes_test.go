package api

import (
	"net/http"
	"reflect"
	"sort"
	"strconv"
	"testing"
)

// bookmarksPath is the route of the reader's bookmarks in book.
func bookmarksPath(bookID int64) string {
	return "/api/books/" + strconv.FormatInt(bookID, 10) + "/bookmarks"
}

// bookmarkPath is the route of one bookmark in book.
func bookmarkPath(bookID, bookmarkID int64) string {
	return bookmarksPath(bookID) + "/" + strconv.FormatInt(bookmarkID, 10)
}

// bookmarksOf lists the session reader's bookmarks in book.
func bookmarksOf(t *testing.T, session *routeSession, bookID int64) []ReadingBookmark {
	t.Helper()
	var items []ReadingBookmark
	session.call(http.MethodGet, bookmarksPath(bookID), nil, http.StatusOK, &items)
	return items
}

// notesOf are the notes of items in page order.
func notesOf(items []ReadingBookmark) []string {
	notes := []string{}
	for _, item := range items {
		notes = append(notes, item.Note)
	}
	return notes
}

func TestBookmarksAreSavedOnePerPageAndDeleted(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, _, book := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "book.cbz", 12)
	session, _ := readerAt(t, newRouteServer(t, c), store, "reader")

	if data := session.call(http.MethodGet, bookmarksPath(book.ID), nil, http.StatusOK, nil); string(data) != "[]\n" {
		t.Fatalf("a book without bookmarks lists %s, want []", data)
	}
	saved := answerOf(t, session.call(http.MethodPost, bookmarksPath(book.ID), map[string]any{"page": 999, "note": "  私人备注  "}, http.StatusCreated, nil))
	fields := []string{}
	for field := range saved {
		fields = append(fields, field)
	}
	sort.Strings(fields)
	if want := []string{"book_id", "created_at", "id", "note", "page", "updated_at"}; !reflect.DeepEqual(fields, want) {
		t.Fatalf("a saved bookmark answers the fields %v, want %v", fields, want)
	}
	if saved["book_id"] != float64(book.ID) || saved["page"] != float64(12) || saved["note"] != "私人备注" {
		t.Fatalf("a bookmark past the last page saved as %v, want page 12 of book %d with the note trimmed", saved, book.ID)
	}

	var again ReadingBookmark
	session.call(http.MethodPost, bookmarksPath(book.ID), map[string]any{"page": 12, "note": ""}, http.StatusCreated, &again)
	if again.ID != int64(saved["id"].(float64)) || again.Note != "" {
		t.Fatalf("saving the same page again answered %+v, want bookmark %v with its note cleared", again, saved["id"])
	}
	session.call(http.MethodPost, bookmarksPath(book.ID), map[string]any{"page": 3, "note": "third page"}, http.StatusCreated, nil)
	if got := notesOf(bookmarksOf(t, session, book.ID)); !reflect.DeepEqual(got, []string{"third page", ""}) {
		t.Fatalf("the book's bookmarks read %q, want the third page's and the last page's in page order", got)
	}

	deleted := answerOf(t, session.call(http.MethodDelete, bookmarkPath(book.ID, again.ID), nil, http.StatusOK, nil))
	if want := map[string]any{"bookmark_id": float64(again.ID)}; !reflect.DeepEqual(deleted, want) {
		t.Fatalf("deleting a bookmark answered %v, want %v", deleted, want)
	}
	if got := notesOf(bookmarksOf(t, session, book.ID)); !reflect.DeepEqual(got, []string{"third page"}) {
		t.Fatalf("after the delete the book's bookmarks read %q", got)
	}
}

func TestBookmarksArePrivateToTheirReader(t *testing.T) {
	c, store, _, dir := newTestController(t)
	_, _, book := seedBookFixture(t, store, dir, "Lib", "Series", "book.cbz", 12)
	_, _, other := seedBookFixture(t, store, dir, "OtherLib", "OtherSeries", "other.cbz", 12)
	server := newRouteServer(t, c)
	alice, _ := readerAt(t, server, store, "alice")
	bob, bobUser := readerAt(t, server, store, "bob")

	var bobs ReadingBookmark
	bob.call(http.MethodPost, bookmarksPath(book.ID), map[string]any{"page": 5, "note": "bob's note"}, http.StatusCreated, &bobs)
	var alices ReadingBookmark
	alice.call(http.MethodPost, bookmarksPath(book.ID), map[string]any{"page": 5, "note": "alice's note", "user_id": bobUser.ID, "book_id": other.ID, "id": bobs.ID}, http.StatusCreated, &alices)
	if alices.ID == bobs.ID || alices.BookID != book.ID {
		t.Fatalf("the body's identity overrode the reader's: %+v", alices)
	}
	if got := notesOf(bookmarksOf(t, alice, book.ID)); !reflect.DeepEqual(got, []string{"alice's note"}) {
		t.Fatalf("alice reads %q", got)
	}
	if got := notesOf(bookmarksOf(t, bob, book.ID)); !reflect.DeepEqual(got, []string{"bob's note"}) {
		t.Fatalf("bob reads %q", got)
	}

	alice.refused(http.MethodDelete, bookmarkPath(book.ID, bobs.ID), nil, http.StatusNotFound, "bookmark_not_found")
	bob.refused(http.MethodDelete, bookmarkPath(other.ID, bobs.ID), nil, http.StatusNotFound, "bookmark_not_found")
	if got := notesOf(bookmarksOf(t, bob, book.ID)); !reflect.DeepEqual(got, []string{"bob's note"}) {
		t.Fatalf("after refused deletes bob reads %q", got)
	}
}

func TestBookmarkRefusals(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, _, book := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "book.cbz", 12)
	session, _ := readerAt(t, newRouteServer(t, c), store, "reader")
	var saved ReadingBookmark
	session.call(http.MethodPost, bookmarksPath(book.ID), map[string]any{"page": 2}, http.StatusCreated, &saved)
	const invalidID, invalidIDEN = "参数无效：ID 不是有效的编号。", "Invalid parameter: the ID is not a valid number."
	cases := []struct {
		name, method, path string
		body               any
		status             int
		code               string
		zh, en             string
	}{
		{"listing in a book ID that is not a number", http.MethodGet, "/api/books/abc/bookmarks", nil, http.StatusBadRequest, "invalid_id", invalidID, invalidIDEN},
		{"saving in a book ID that is not positive", http.MethodPost, "/api/books/0/bookmarks", map[string]int{"page": 1}, http.StatusBadRequest, "invalid_id", invalidID, invalidIDEN},
		{"deleting a bookmark ID that is not a number", http.MethodDelete, bookmarksPath(book.ID) + "/abc", nil, http.StatusBadRequest, "invalid_id", invalidID, invalidIDEN},
		{"saving a body that is not JSON", http.MethodPost, bookmarksPath(book.ID), "{", http.StatusBadRequest, "invalid_body", "参数无效：请求内容的格式不对。", "Invalid parameter: the request body is malformed."},
		{"listing in a book that does not exist", http.MethodGet, bookmarksPath(999999), nil, http.StatusNotFound, "book_not_found", "书不存在。", "Book not found."},
		{"saving in a book that does not exist", http.MethodPost, bookmarksPath(999999), map[string]int{"page": 1}, http.StatusNotFound, "book_not_found", "书不存在。", "Book not found."},
		{"deleting a bookmark that does not exist", http.MethodDelete, bookmarkPath(book.ID, 999999), nil, http.StatusNotFound, "bookmark_not_found", "书签不存在。", "Bookmark not found."},
		{"deleting a bookmark through another book", http.MethodDelete, bookmarkPath(999999, saved.ID), nil, http.StatusNotFound, "bookmark_not_found", "书签不存在。", "Bookmark not found."},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			answer := session.refused(tc.method, tc.path, tc.body, tc.status, tc.code)
			if answer.ZH != tc.zh || answer.EN != tc.en {
				t.Fatalf("messages zh=%q en=%q, want %q and %q", answer.ZH, answer.EN, tc.zh, tc.en)
			}
		})
	}
	if got := bookmarksOf(t, session, book.ID); len(got) != 1 || got[0].ID != saved.ID {
		t.Fatalf("after the refusals the book's bookmarks are %+v", got)
	}
}

func TestBookmarksThatCannotBeStoredAreAnInternalFailure(t *testing.T) {
	c, store, _, _ := newTestController(t)
	_, _, book := seedBookFixture(t, store, t.TempDir(), "Lib", "Series", "book.cbz", 12)
	session, _ := readerAt(t, newRouteServer(t, c), store, "reader")
	if _, err := store.DB().Exec(`ALTER TABLE reading_bookmarks RENAME TO unavailable_bookmarks`); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		method, path string
		body         any
	}{
		{http.MethodGet, bookmarksPath(book.ID), nil},
		{http.MethodPost, bookmarksPath(book.ID), map[string]int{"page": 1}},
		{http.MethodDelete, bookmarkPath(book.ID, 1), nil},
	} {
		answer := session.refused(tc.method, tc.path, tc.body, http.StatusInternalServerError, "internal")
		if _, leaked := answer.Body["error"]; leaked {
			t.Fatalf("%s %s answered the failure's text: %v", tc.method, tc.path, answer.Body)
		}
	}
}
