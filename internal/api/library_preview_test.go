package api

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"yomifolio/internal/database"
)

const previewEndpoint = "/api/libraries/preview"

type previewRow struct {
	Path, Series, Volume string
	Conflict             bool
}

func TestLibraryPreviewMatchesScan(t *testing.T) {
	c, store, _, _ := newTestController(t)
	root := t.TempDir()
	want := []previewRow{
		{"Author/Title/Extras/a.cbz", "Author", "Title", false},
		{"Author/b.cbz", "Author", "", false},
		{"Loose.1.cbz", "Loose.1", "", false},
	}
	files := map[string][]byte{}
	for _, row := range want {
		p := filepath.Join(root, row.Path)
		if err := os.MkdirAll(filepath.Dir(p), 0755); err != nil {
			t.Fatal(err)
		}
		if err := writeTestCBZ(p, map[string][]byte{"1.png": readerPagePNG(t, 30, 30)}); err != nil {
			t.Fatal(err)
		}
		data, err := os.ReadFile(p)
		if err != nil {
			t.Fatal(err)
		}
		files[p] = data
	}
	body, _ := json.Marshal(map[string]string{"path": root, "scan_formats": "cbz"})
	rec := asAdmin(t, c, http.MethodPost, previewEndpoint, body)
	var got struct {
		Items   []previewRow
		Sampled bool
	}
	if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &got) != nil || got.Sampled || len(got.Items) != len(want) {
		t.Fatalf("preview %d %s", rec.Code, rec.Body)
	}
	ctx := context.Background()
	if libs, err := store.ListLibraries(ctx); err != nil || len(libs) != 0 {
		t.Fatalf("preview created libraries: %v %v", libs, err)
	}
	for i, row := range want {
		if got.Items[i] != row {
			t.Fatalf("got %+v want %+v", got.Items[i], row)
		}
		p := filepath.Join(root, row.Path)
		if data, err := os.ReadFile(p); err != nil || !bytes.Equal(data, files[p]) {
			t.Fatalf("preview modified %q: %v", p, err)
		}
	}
	lib, err := store.CreateLibrary(ctx, database.CreateLibraryParams{Name: "Preview", Path: root, ScanMode: "manual", ScanFormats: "cbz"})
	if err != nil {
		t.Fatal(err)
	}
	if err := c.scanner.ScanLibrary(ctx, lib.ID, root, true, nil); err != nil {
		t.Fatal(err)
	}
	for _, row := range got.Items {
		b, err := store.GetBookByPath(ctx, filepath.Join(root, row.Path))
		if err != nil {
			t.Fatal(err)
		}
		s, err := store.GetSeries(ctx, b.SeriesID)
		if err != nil || s.Path != filepath.Join(root, row.Series) || b.Volume != row.Volume {
			t.Fatalf("scan %q %q vs preview %+v: %v", s.Path, b.Volume, row, err)
		}
	}
}

func TestLibraryPreviewConflicts(t *testing.T) {
	c, _, _, _ := newTestController(t)
	root := t.TempDir()
	if err := os.Mkdir(filepath.Join(root, "Mix"), 0755); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"Mix/a.cbz", "Mix.cbz", "Solo.cbz", "Solo.zip", "Solo.cbr", "Other.rar"} {
		if err := os.WriteFile(filepath.Join(root, name), nil, 0644); err != nil {
			t.Fatal(err)
		}
	}
	body, _ := json.Marshal(map[string]string{"path": root, "scan_formats": "cbz,zip"})
	rec := asAdmin(t, c, http.MethodPost, previewEndpoint, body)
	var got struct{ Items []previewRow }
	if json.Unmarshal(rec.Body.Bytes(), &got) != nil || len(got.Items) != 4 {
		t.Fatal(rec.Body.String())
	}
	for _, row := range got.Items {
		if !row.Conflict {
			t.Fatalf("missing conflict %+v", row)
		}
	}
}

func TestLibraryPreviewSample(t *testing.T) {
	c, _, _, _ := newTestController(t)
	root := t.TempDir()
	for i := 1; i <= 51; i++ {
		if err := os.WriteFile(filepath.Join(root, fmt.Sprintf("%02d.cbz", i)), nil, 0644); err != nil {
			t.Fatal(err)
		}
		if i >= 50 {
			body, _ := json.Marshal(map[string]string{"path": root})
			rec := asAdmin(t, c, http.MethodPost, previewEndpoint, body)
			var got LibraryPreview
			if json.Unmarshal(rec.Body.Bytes(), &got) != nil || len(got.Items) != 50 || got.Sampled != (i > 50) || got.Items[49].Path != "50.cbz" {
				t.Fatalf("at %d files got %d rows sampled=%t", i, len(got.Items), got.Sampled)
			}
		}
	}
}

func TestLibraryPreviewInvalidRoot(t *testing.T) {
	c, _, _, _ := newTestController(t)
	root := t.TempDir()
	file := filepath.Join(root, "book.cbz")
	if err := os.WriteFile(file, nil, 0644); err != nil {
		t.Fatal(err)
	}
	admin := libraryAdmin(t, c)
	for _, path := range []string{"", file, filepath.Join(root, "missing")} {
		refusedInBothLanguages(t, admin.refused(http.MethodPost, previewEndpoint, map[string]string{"path": path}, 422, "library_invalid"))
	}
}

type cancelPreviewBody struct {
	*bytes.Reader
	cancel context.CancelFunc
}

func (b cancelPreviewBody) Read(p []byte) (int, error) {
	b.cancel()
	return b.Reader.Read(p)
}

func TestLibraryPreviewCancel(t *testing.T) {
	c, _, _, _ := newTestController(t)
	router := signedInRouter(t, c)
	data, _ := json.Marshal(map[string]string{"path": t.TempDir()})
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	req := httptest.NewRequestWithContext(ctx, http.MethodPost, previewEndpoint, cancelPreviewBody{bytes.NewReader(data), cancel})
	rec := router.serve(req)
	if rec.Code != http.StatusRequestTimeout {
		t.Fatalf("cancelled preview %d %s", rec.Code, rec.Body)
	}
}

func TestLibraryPreviewSparseSample(t *testing.T) {
	c, _, _, _ := newTestController(t)
	root := t.TempDir()
	for i := 0; i < 1001; i++ {
		if err := os.WriteFile(filepath.Join(root, fmt.Sprintf("%d.txt", i)), nil, 0644); err != nil {
			t.Fatal(err)
		}
	}
	body, _ := json.Marshal(map[string]string{"path": root})
	rec := asAdmin(t, c, http.MethodPost, previewEndpoint, body)
	var got struct {
		Checked int
		Sampled bool
	}
	if json.Unmarshal(rec.Body.Bytes(), &got) != nil || got.Checked != 1000 || !got.Sampled {
		t.Fatalf("sparse sample %s", rec.Body)
	}
}
