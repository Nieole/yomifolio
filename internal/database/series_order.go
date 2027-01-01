package database

// SeriesSortField is a field the shelf and a smart shelf sort series by; series of equal value follow
// by name.
type SeriesSortField string

const (
	SortByName     SeriesSortField = "name"
	SortByCreated  SeriesSortField = "created"
	SortByContent  SeriesSortField = "content"
	SortByLastRead SeriesSortField = "lastread"
	SortByUpdated  SeriesSortField = "updated"
	SortByRating   SeriesSortField = "rating"
	SortByVolumes  SeriesSortField = "volumes"
	SortByBooks    SeriesSortField = "books"
	SortByPages    SeriesSortField = "pages"
	SortByRead     SeriesSortField = "read"
	SortByPersonal SeriesSortField = "personal"
	SortByFavorite SeriesSortField = "favorite"
)

// SeriesSortFields lists every SeriesSortField, in the order the sort menus offer them.
func SeriesSortFields() []SeriesSortField {
	return []SeriesSortField{SortByName, SortByCreated, SortByContent, SortByLastRead, SortByUpdated, SortByRating, SortByVolumes, SortByBooks, SortByPages, SortByRead, SortByPersonal, SortByFavorite}
}

// SeriesReadState is where the reader stands in a series, as the shelf and a smart shelf filter by it.
type SeriesReadState string

const (
	// ReadStateUnread is a series none of whose books the reader opened.
	ReadStateUnread SeriesReadState = "unread"
	// ReadStateReading is a series the reader opened but has not finished every book of.
	ReadStateReading SeriesReadState = "reading"
	// ReadStateCompleted is a series with books, every one of them finished.
	ReadStateCompleted SeriesReadState = "completed"
)

// SeriesReadStates lists every SeriesReadState.
func SeriesReadStates() []SeriesReadState {
	return []SeriesReadState{ReadStateUnread, ReadStateReading, ReadStateCompleted}
}
