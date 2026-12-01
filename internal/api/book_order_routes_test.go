package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	"yomifolio/internal/database"

	"github.com/go-chi/chi/v5"
)

// TestReaderNextBookFollowsJapaneseVolumeOrder 从第一卷起沿 /api/book-next 一路翻到 404，
// 走过的卷序就是阅读器的书序：「第二巻 / 第十巻 / 第十二巻」要按 2、10、12 前进，
// 而不是按字符排成 2、12、10。
func TestReaderNextBookFollowsJapaneseVolumeOrder(t *testing.T) {
	c, store, _, root := newTestController(t)
	// 插入顺序故意与书序不同，免得按 id 排也能碰巧通过。
	lib, series, last := seedBookFixture(t, store, root, "Lib", "Series", "第十二巻.cbz", 10)
	first := createSeriesBook(t, store, lib, series, "第二巻.cbz")
	createSeriesBook(t, store, lib, series, "第十巻.cbz")
	mkTestUser(t, store, "reader", database.RoleRegular)

	r := chi.NewRouter()
	c.SetupRoutes(r)
	srv := httptest.NewServer(r)
	t.Cleanup(srv.Close)
	cl := newAuthClient(t)
	if resp, body := authDo(t, cl, http.MethodPost, srv.URL+"/api/auth/login", "",
		map[string]string{"username": "reader", "password": "password1"}); resp.StatusCode != http.StatusOK {
		t.Fatalf("login want 200 got %d (body=%s)", resp.StatusCode, body)
	}

	visited := []string{first.Name}
	id := first.ID
	for range 4 {
		resp, body := authDo(t, cl, http.MethodGet, srv.URL+"/api/book-next/"+strconv.FormatInt(id, 10), "", nil)
		if resp.StatusCode == http.StatusNotFound {
			break
		}
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("GET /api/book-next/%d want 200 or 404 got %d (body=%s)", id, resp.StatusCode, body)
		}
		var next struct {
			ID   int64  `json:"id"`
			Name string `json:"name"`
		}
		if err := json.Unmarshal(body, &next); err != nil {
			t.Fatalf("decode next book: %v (body=%s)", err, body)
		}
		visited = append(visited, next.Name)
		id = next.ID
	}

	want := []string{"第二巻.cbz", "第十巻.cbz", last.Name}
	if len(visited) != len(want) {
		t.Fatalf("visited %v want %v", visited, want)
	}
	for i := range want {
		if visited[i] != want[i] {
			t.Fatalf("visited %v want %v", visited, want)
		}
	}
}

func createSeriesBook(t *testing.T, store database.Store, lib database.Library, series database.Series, name string) database.Book {
	t.Helper()
	book, err := store.CreateBook(context.Background(), database.CreateBookParams{
		SeriesID: series.ID, LibraryID: lib.ID, Name: name,
		Path: filepath.Join(series.Path, name), Size: 1024,
		FileModifiedAt: time.Now(), PageCount: 10,
	})
	if err != nil {
		t.Fatalf("CreateBook %s: %v", name, err)
	}
	return book
}
