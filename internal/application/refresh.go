package application

// Refresh tells browsers which catalogue reads a completed change made stale. Every scope field
// narrows it; the zero value names no scope and refreshes everything.
type Refresh struct {
	Areas     []RefreshArea `json:"areas,omitempty"`
	LibraryID int64         `json:"library_id,omitempty"`
	SeriesID  int64         `json:"series_id,omitempty"`
}

// RefreshArea is one family of browser reads a refresh can name.
type RefreshArea string

const (
	RefreshCatalog      RefreshArea = "catalog"
	RefreshCollections  RefreshArea = "collections"
	RefreshOrganize     RefreshArea = "organize"
	RefreshReviews      RefreshArea = "reviews"
	RefreshStats        RefreshArea = "stats"
	RefreshReadingLists RefreshArea = "reading-lists"
)
