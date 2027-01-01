package scanner

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"yomifolio/internal/database"
)

func TestContentOrderTracksOnlySupplementaryBooks(t *testing.T) {
	root, store, lib, path := newScannerTestLibrary(t)
	s := newRehomeScanner(t, store)
	defer s.Close()
	write := func(series, name string) {
		t.Helper()
		if err := writeScannerTestCBZ(filepath.Join(path, series, name+".cbz"), map[string][]byte{"001.png": testPNG1x1, "info.txt": []byte(series)}); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Mkdir(filepath.Join(path, "Zulu"), 0755); err != nil {
		t.Fatal(err)
	}
	write("Series Alpha", "Original")
	for i := 1; i <= 101; i++ {
		write("Zulu", fmt.Sprintf("Vol %d", i))
	}
	scanOnceForRehome(t, s, lib)
	first := func(store database.Store, want string) {
		t.Helper()
		rows, n, err := store.SearchSeriesPaged(context.Background(), 0, database.SeriesListFilters{}, 1, 0, "content_desc")
		if err != nil || n != 2 || len(rows) != 1 || rows[0].Name != want {
			t.Fatalf("expected %s first of two, got %+v total=%d err=%v", want, rows, n, err)
		}
	}
	first(store, "Series Alpha")
	check := func(kind, unit string, want int64) {
		t.Helper()
		rows, _, err := store.SearchSeriesPaged(context.Background(), 0, database.SeriesListFilters{Recent: kind, Keyword: "Zulu"}, 1, 0, "content_desc")
		if err != nil || len(rows) != 1 || rows[0].ArrivalCount != want || rows[0].ArrivalUnit != unit {
			t.Fatalf("%s arrival %+v err=%v", kind, rows, err)
		}
	}
	check("added", "volume", 101)
	if _, err := store.DB().Exec("UPDATE series SET updated_at='2020-01-01 00:00:00' WHERE name='Zulu'"); err != nil {
		t.Fatal(err)
	}

	write("Zulu", "Vol 102")
	scanOnceForRehome(t, s, lib)
	first(store, "Zulu")
	check("updated", "volume", 1)
	rows, _, err := store.SearchSeriesPaged(context.Background(), 0, database.SeriesListFilters{}, 1, 0, "updated_asc")
	if err != nil || len(rows) != 1 || rows[0].UpdatedAt.Year() != 2020 {
		t.Fatalf("adding a book changed metadata order: %+v %v", rows, err)
	}
	write("Zulu", "Chapter 103")
	write("Zulu", "Extra")
	scanOnceForRehome(t, s, lib)
	check("updated", "book", 2)

	if err := os.Rename(filepath.Join(path, "Series Alpha", "Original.cbz"), filepath.Join(path, "Series Alpha", "Changed.cbz")); err != nil {
		t.Fatal(err)
	}
	scanOnceForRehome(t, s, lib)
	scanOnceForRehome(t, s, lib)
	reopened, err := database.NewStore(filepath.Join(root, "manga.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	first(reopened, "Zulu")
	rows, n, err := reopened.SearchSeriesPaged(context.Background(), 0, database.SeriesListFilters{Recent: "updated"}, 10, 0, "content_desc")
	if err != nil || n != 1 || len(rows) != 1 || rows[0].ArrivalCount != 2 {
		t.Fatalf("rename or rescan counted: %+v %v", rows, err)
	}
}
