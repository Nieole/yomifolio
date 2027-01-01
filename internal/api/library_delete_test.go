package api

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"testing"
	"time"

	"yomifolio/internal/application/libraries"
	"yomifolio/internal/database"
	"yomifolio/internal/runhandle"
	"yomifolio/internal/task"
)

func TestDeleteLibraryHTTPReportsSharedCoverageWithoutCancellingWork(t *testing.T) {
	for _, kind := range []string{"shared-local", "global"} {
		t.Run(kind, func(t *testing.T) {
			c, store, _, _ := newTestController(t)
			lib, _, _ := seedBookFixture(t, store, t.TempDir(), "Target", "Series", "book.cbz", 3)
			other, err := store.CreateLibrary(context.Background(), database.CreateLibraryParams{Name: "Other", Path: t.TempDir(), ScanMode: "none", ScanInterval: 60, ScanFormats: "cbz"})
			if err != nil {
				t.Fatal(err)
			}
			spec := task.RunSpec{Identity: task.Identity{Type: "deletion_occupier", Scope: task.ScopeLibrary, ScopeID: lib.ID}, LibraryIDs: []int64{lib.ID}, Trigger: task.TriggerManual, CanCancel: true, Key: "misleading-library-key"}
			if kind == "shared-local" {
				spec.LibraryIDs = []int64{lib.ID, other.ID}
			}
			if kind == "global" {
				spec.Identity.Scope = task.ScopeSystem
				spec.Identity.ScopeID = 0
				spec.LibraryIDs = []int64{task.AllLibraries}
			}
			finish := make(chan struct{})
			defer close(finish)
			launched, err := c.runtime.Runs.Start(context.Background(), spec, func(ctx context.Context, _ *runhandle.Handle) (task.Result, error) {
				select {
				case <-finish:
					return task.Result{}, nil
				case <-ctx.Done():
					return task.Result{}, ctx.Err()
				}
			})
			if err != nil {
				t.Fatal(err)
			}
			answer := libraryAdmin(t, c).refused(http.MethodDelete, fmt.Sprintf("/api/libraries/%d", lib.ID), nil, http.StatusConflict, "library_busy")
			if answer.ZH != "资料库正在使用，未删除。请结束列出的工作后重试。" || answer.EN != "The library is in use and was not deleted. Finish the listed work and retry." {
				t.Fatalf("busy texts zh=%q en=%q", answer.ZH, answer.EN)
			}
			var result struct {
				Deleted   bool                   `json:"deleted"`
				Conflicts []task.LibraryConflict `json:"conflicts"`
			}
			if raw, err := json.Marshal(answer.Body); err != nil || json.Unmarshal(raw, &result) != nil {
				t.Fatalf("decode %+v: %v", answer.Body, err)
			}
			if result.Deleted || len(result.Conflicts) != 1 {
				t.Fatalf("conflict contract=%+v", result)
			}
			conflict := result.Conflicts[0]
			if conflict.RunID != launched.Run.ID || conflict.Scope != spec.Identity.Scope || conflict.CanCancelForLibrary != (kind == "local") {
				t.Fatalf("coverage contract=%+v", conflict)
			}
			run, err := c.runtime.Tasks.LoadRun(context.Background(), launched.Run.ID)
			if err != nil || run.Status != task.StatusRunning {
				t.Fatalf("delete cancelled occupied work: %+v %v", run, err)
			}
			if _, err := store.GetLibrary(context.Background(), lib.ID); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func TestDeleteLibraryHTTPPreservesCancellationFactsOnEveryOutcome(t *testing.T) {
	for _, mode := range []string{"success", "read-busy", "database-failure", "request-cancel"} {
		t.Run(mode, func(t *testing.T) {
			c, store, _, root := newTestController(t)
			lib, _, _ := seedBookFixture(t, store, root, "Drain", "Series", "book.cbz", 1)
			if mode == "read-busy" {
				release, err := c.runtime.Engine.AcquireLibraryRead(lib.ID)
				if err != nil {
					t.Fatal(err)
				}
				defer release()
			}
			if mode == "database-failure" {
				if _, err := store.DB().Exec(`CREATE TRIGGER reject_delete_http BEFORE DELETE ON libraries BEGIN SELECT RAISE(ABORT,'rejected'); END`); err != nil {
					t.Fatal(err)
				}
			}
			admin := signedInRouter(t, c)
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			launched, err := c.runtime.Runs.Start(context.Background(), task.RunSpec{Identity: task.Identity{Type: "local_delete", Scope: task.ScopeSeries, ScopeID: 17}, LibraryIDs: []int64{lib.ID}, Trigger: task.TriggerManual, CanCancel: true}, func(bodyCtx context.Context, _ *runhandle.Handle) (task.Result, error) {
				<-bodyCtx.Done()
				if mode == "request-cancel" {
					cancel()
				}
				return task.Result{}, bodyCtx.Err()
			})
			if err != nil {
				t.Fatal(err)
			}
			rec := admin.serve(httptest.NewRequestWithContext(ctx, http.MethodDelete, fmt.Sprintf("/api/libraries/%d", lib.ID), nil))
			want := map[string]int{"success": 200, "read-busy": 409, "database-failure": 500, "request-cancel": 408}[mode]
			if rec.Code != want {
				t.Fatalf("HTTP%d %s", rec.Code, rec.Body.String())
			}
			var result struct {
				libraries.DeleteResult
				Code   string  `json:"code"`
				Status *string `json:"status"`
			}
			if err := json.Unmarshal(rec.Body.Bytes(), &result); err != nil {
				t.Fatal(err)
			}
			wantCode := map[string]string{"read-busy": "library_busy", "database-failure": "library_delete_failed", "request-cancel": "library_delete_cancelled"}[mode]
			if result.Code != wantCode || result.Status != nil {
				t.Fatalf("outcome code=%q status=%v, want code %q and no status", result.Code, result.Status, wantCode)
			}
			if len(result.CancellationRequested) != 1 || result.CancellationRequested[0] != launched.Run.ID || result.Deleted != (mode == "success") {
				t.Fatalf("lost cancellation/commit: %+v", result)
			}
			if mode != "request-cancel" && len(result.ExitedRuns) != 1 {
				t.Fatalf("exit not reported: %+v", result)
			}
			if mode == "read-busy" && (!result.DrainTimedOut || len(result.Conflicts) != 1) {
				t.Fatalf("busy facts=%+v", result)
			}
			if mode != "success" {
				if _, err := store.GetLibrary(context.Background(), lib.ID); err != nil {
					t.Fatal(err)
				}
			}
		})
	}
}

func TestDeleteLibraryHTTPPreservesReadConflictAndMissingIdentity(t *testing.T) {
	c, store, _, _ := newTestController(t)
	lib, _, _ := seedBookFixture(t, store, t.TempDir(), "Target", "Series", "book.cbz", 3)
	release, err := c.taskEngine.engine.AcquireLibraryRead(lib.ID)
	if err != nil {
		t.Fatal(err)
	}
	admin := libraryAdmin(t, c)
	path := fmt.Sprintf("/api/libraries/%d", lib.ID)
	busy := admin.refused(http.MethodDelete, path, nil, http.StatusConflict, "library_busy")
	if busy.Body["drain_timed_out"] != true || busy.Body["deleted"] != false {
		t.Fatalf("read conflict facts: %+v", busy.Body)
	}
	release()
	var deleted map[string]any
	admin.call(http.MethodDelete, path, nil, http.StatusOK, &deleted)
	if deleted["deleted"] != true || deleted["library_id"] != float64(lib.ID) {
		t.Fatalf("idle delete answered %+v", deleted)
	}
	if _, has := deleted["status"]; has {
		t.Fatalf("deletion still answers a status: %+v", deleted)
	}
	gone := admin.refused(http.MethodDelete, path, nil, http.StatusNotFound, "library_not_found")
	if gone.ZH != "资料库不存在。" || gone.EN != "Library not found." {
		t.Fatalf("not found texts zh=%q en=%q", gone.ZH, gone.EN)
	}
}

func TestDeleteLibraryExplainsCancelledAndFailedDeletionsInBothLanguages(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, _, _ := seedBookFixture(t, store, root, "Target", "Series", "book.cbz", 1)
	if _, err := store.DB().Exec(`CREATE TRIGGER reject_delete_texts BEFORE DELETE ON libraries BEGIN SELECT RAISE(ABORT,'rejected'); END`); err != nil {
		t.Fatal(err)
	}
	failed := libraryAdmin(t, c).refused(http.MethodDelete, fmt.Sprintf("/api/libraries/%d", lib.ID), nil, http.StatusInternalServerError, "library_delete_failed")
	if failed.ZH != "删除资料库失败，资料库未删除。" || failed.EN != "The library could not be deleted and was kept." || failed.Body["deleted"] != false {
		t.Fatalf("failed deletion: %+v zh=%q en=%q", failed.Body, failed.ZH, failed.EN)
	}

	if _, err := store.DB().Exec(`DROP TRIGGER reject_delete_texts`); err != nil {
		t.Fatal(err)
	}
	admin := signedInRouter(t, c)
	for _, locale := range []string{"zh-CN", "en-US"} {
		// The deletion's own drain cancels the run, and the run's exit cancels the request.
		ctx, cancel := context.WithCancel(context.Background())
		defer cancel()
		if _, err := c.runtime.Runs.Start(context.Background(), task.RunSpec{Identity: task.Identity{Type: task.Type("local_delete_" + locale), Scope: task.ScopeLibrary, ScopeID: lib.ID}, LibraryIDs: []int64{lib.ID}, Trigger: task.TriggerManual, CanCancel: true}, func(bodyCtx context.Context, _ *runhandle.Handle) (task.Result, error) {
			<-bodyCtx.Done()
			cancel()
			return task.Result{}, bodyCtx.Err()
		}); err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequestWithContext(ctx, http.MethodDelete, fmt.Sprintf("/api/libraries/%d", lib.ID), nil)
		req.Header.Set("X-App-Locale", locale)
		rec := admin.serve(req)
		var answer struct {
			Code  string `json:"code"`
			Error string `json:"error"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &answer); err != nil {
			t.Fatal(err)
		}
		want := map[string]string{"zh-CN": "删除请求已取消，资料库未删除。", "en-US": "The deletion request was cancelled. The library was not deleted."}[locale]
		if rec.Code != http.StatusRequestTimeout || answer.Code != "library_delete_cancelled" || answer.Error != want {
			t.Fatalf("%s cancelled deletion: %d %s", locale, rec.Code, rec.Body.String())
		}
	}
}

func TestDeleteLibraryWaitsForActualBookDownloadClosure(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, _, book := seedBookFixture(t, store, root, "Download", "Series", "book.cbz", 1)
	payload := []byte("whole book bytes")
	if err := os.WriteFile(book.Path, payload, 0600); err != nil {
		t.Fatal(err)
	}
	entered, resume, done := make(chan struct{}), make(chan struct{}), make(chan struct{})
	gate := &downloadFlushGate{ResponseWriter: httptest.NewRecorder(), entered: entered, resume: resume}
	go func() {
		defer close(done)
		c.media.serveBookFile(gate, requestWithRouteParam(http.MethodGet, "/api/books/x/file", nil, "bookId", strconv.FormatInt(book.ID, 10)))
	}()
	defer func() {
		select {
		case <-resume:
		default:
			close(resume)
		}
		select {
		case <-done:
		case <-time.After(10 * time.Second):
			t.Error("download did not close")
		}
	}()
	select {
	case <-entered:
	case <-time.After(10 * time.Second):
		t.Fatal("download did not begin")
	}
	admin := signedInRouter(t, c)
	path := fmt.Sprintf("/api/libraries/%d", lib.ID)
	rec := admin.send(http.MethodDelete, path, nil)
	if rec.Code != http.StatusConflict {
		t.Fatalf("active download delete HTTP%d %s", rec.Code, rec.Body.String())
	}
	if _, err := store.GetLibrary(context.Background(), lib.ID); err != nil {
		t.Fatal(err)
	}
	close(resume)
	select {
	case <-done:
	case <-time.After(10 * time.Second):
		t.Fatal("download did not close after response resumed")
	}
	rec = admin.send(http.MethodDelete, path, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("closed download delete HTTP%d %s", rec.Code, rec.Body.String())
	}
	if data, err := os.ReadFile(book.Path); err != nil || !bytes.Equal(data, payload) {
		t.Fatalf("download bytes removed: %q %v", data, err)
	}
}

func TestDeleteLibraryProtectedBeforeCancellation(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, _, book := seedBookFixture(t, store, root, "Managed", "Series", "book.cbz", 1)
	protectLibrary(t, store, lib.ID)
	libraryAdmin(t, c).refused(http.MethodDelete, fmt.Sprintf("/api/libraries/%d", lib.ID), nil, http.StatusConflict, "relocation_protected")
	if _, err := store.GetBook(context.Background(), book.ID); err != nil {
		t.Fatal(err)
	}
}

func TestDeleteLibraryImpactWithStorageOffline(t *testing.T) {
	c, store, _, root := newTestController(t)
	lib, series, book := seedBookFixture(t, store, root, "Managed", "Series", "book.cbz", 1)
	seedBookArchivePages(t, c, book, []byte("original"))
	original, err := os.ReadFile(book.Path)
	if err != nil {
		t.Fatal(err)
	}
	seedBookFixture(t, store, root, "Other", "Series", "book.cbz", 1)
	admin := libraryAdmin(t, c)
	if _, err := store.DB().Exec("INSERT INTO series_custom_fields VALUES(?, 'source', 'manual')", series.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := store.DB().Exec("INSERT INTO user_book_progress(user_id,book_id,last_read_page) SELECT id,?,1 FROM users WHERE username='library-admin'", book.ID); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(lib.Path, lib.Path+".offline"); err != nil {
		t.Fatal(err)
	}
	path := fmt.Sprintf("/api/libraries/%d", lib.ID)
	var got map[string]any
	mkTestUser(t, store, "impact-reader", database.RoleRegular)
	newRouteServer(t, c).signIn("impact-reader").refused(http.MethodGet, path+"/removal-impact", nil, http.StatusForbidden, "admin_required")
	admin.call(http.MethodGet, path+"/removal-impact", nil, http.StatusOK, &got)
	for _, key := range []string{"series", "books", "custom_fields", "progress"} {
		if got[key] != float64(1) {
			t.Fatalf("impact %v", got)
		}
	}
	admin.call(http.MethodDelete, path, nil, http.StatusOK, &got)
	for _, query := range []string{"SELECT COUNT(*) FROM series WHERE id=?", "SELECT COUNT(*) FROM series_custom_fields WHERE series_id=?", "SELECT COUNT(*) FROM books WHERE series_id=?"} {
		var count int
		if err := store.DB().QueryRow(query, series.ID).Scan(&count); err != nil || count != 0 {
			t.Fatalf("%s: %d %v", query, count, err)
		}
	}
	var count int
	if err := store.DB().QueryRow("SELECT COUNT(*) FROM user_book_progress WHERE book_id=?", book.ID).Scan(&count); err != nil || count != 0 {
		t.Fatalf("progress %d %v", count, err)
	}
	if err := os.Rename(lib.Path+".offline", lib.Path); err != nil {
		t.Fatal(err)
	}
	if data, err := os.ReadFile(book.Path); err != nil || !bytes.Equal(data, original) {
		t.Fatalf("archive changed %v", err)
	}
}
