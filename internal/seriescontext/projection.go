package seriescontext

import (
	"sort"
	"strings"
	"yomifolio/internal/booksort"
	"yomifolio/internal/reading"
)

// Volume summarizes the books of a series filed under one volume name.
type Volume struct {
	Name        string
	BookCount   int
	TotalPages  int64
	ReadPages   int64
	CoverBookID int64 // zero when no book of the volume has a cover
	BookIDs     []int64
}

// Volumes groups books, already in reading order, by their volume name with surrounding spaces
// trimmed; books without one belong to no volume. Each volume lists its books in the order given,
// and volumes are ordered by their names (booksort.CompareLabels).
func Volumes(books []reading.BookView) []Volume {
	byName := make(map[string]*Volume)
	for _, view := range books {
		book := view.Facts
		name := strings.TrimSpace(book.Volume)
		if name == "" {
			continue
		}
		volume, ok := byName[name]
		if !ok {
			volume = &Volume{Name: name}
			byName[name] = volume
		}
		volume.BookCount++
		volume.TotalPages += book.PageCount
		volume.ReadPages += view.Inspect().ReadPages
		volume.BookIDs = append(volume.BookIDs, book.ID)
		if volume.CoverBookID == 0 && book.CoverPath.Valid && strings.TrimSpace(book.CoverPath.String) != "" {
			volume.CoverBookID = book.ID
		}
	}
	items := make([]Volume, 0, len(byName))
	for _, volume := range byName {
		items = append(items, *volume)
	}
	sort.Slice(items, func(i, j int) bool {
		return booksort.CompareLabels(items[i].Name, items[j].Name) < 0
	})
	return items
}
