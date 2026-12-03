// 本文件回归测试 ListSeriesByLibraryLite —— 扫描对账 / 批量刮削使用的系列投影：只列这个资料库的系列，
// 带系列自身的各列。

package database

import (
	"context"
	"database/sql"
	"path/filepath"
	"testing"
)

func TestListSeriesByLibraryLiteListsTheLibrarysOwnSeries(t *testing.T) {
	ctx := context.Background()
	store := newStoreForTest(t)

	createLibrary := func(name string) Library {
		t.Helper()
		lib, err := store.CreateLibrary(ctx, CreateLibraryParams{
			Name:         name,
			Path:         filepath.Join(t.TempDir(), name),
			ScanMode:     "none",
			ScanInterval: 60,
			ScanFormats:  "cbz",
		})
		if err != nil {
			t.Fatalf("create library %s failed: %v", name, err)
		}
		return lib
	}
	main, other := createLibrary("Main"), createLibrary("Other")
	createSeries := func(lib Library, name string, title sql.NullString) Series {
		t.Helper()
		series, err := store.CreateSeries(ctx, CreateSeriesParams{
			LibraryID:   lib.ID,
			Name:        name,
			Path:        filepath.Join(lib.Path, name),
			NameInitial: name[:1],
			Title:       title,
		})
		if err != nil {
			t.Fatalf("create series %s failed: %v", name, err)
		}
		return series
	}
	alpha := createSeries(main, "Alpha", sql.NullString{String: "Alpha Title", Valid: true})
	beta := createSeries(main, "Beta", sql.NullString{})
	createSeries(other, "Gamma", sql.NullString{})

	lite, err := store.ListSeriesByLibraryLite(ctx, main.ID)
	if err != nil {
		t.Fatalf("ListSeriesByLibraryLite failed: %v", err)
	}

	got := map[int64]Series{}
	for _, row := range lite {
		got[row.ID] = row
	}
	if len(got) != 2 {
		t.Fatalf("listed %d series, want Alpha and Beta of Main only: %+v", len(got), lite)
	}
	for _, want := range []Series{alpha, beta} {
		row, ok := got[want.ID]
		if !ok {
			t.Fatalf("series %s missing from %+v", want.Name, lite)
		}
		if row.LibraryID != main.ID || row.Name != want.Name || row.Title != want.Title || row.Path != want.Path || row.NameInitial != want.NameInitial {
			t.Fatalf("series %s listed as %+v, want %+v", want.Name, row, want)
		}
	}
}
