// 守 /api/events 上的刷新帧：带作用域的 `refresh:{json}` 送到每个角色，没有消费者的帧不再出现，
// 运行推送帧与它的投递链原样保留。

package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"yomifolio/internal/config"
	"yomifolio/internal/database"
	"yomifolio/internal/metadata"
	"yomifolio/internal/proposal"
)

const refreshFramePrefix = "refresh:"

// refreshScope decodes a refresh frame's payload; ok is false for every other frame.
func refreshScope(t *testing.T, frame string) (map[string]any, bool) {
	t.Helper()
	if !strings.HasPrefix(frame, refreshFramePrefix) {
		return nil, false
	}
	var scope map[string]any
	if err := json.Unmarshal([]byte(strings.TrimPrefix(frame, refreshFramePrefix)), &scope); err != nil {
		t.Fatalf("refresh frame carries no JSON object: %q (%v)", frame, err)
	}
	return scope, true
}

// awaitFrame reads frames until match accepts one, returning every frame read on the way, the matching one last.
func (s *eventStream) awaitFrame(t *testing.T, match func(string) bool) []string {
	t.Helper()
	var got []string
	deadline := time.After(30 * time.Second)
	for {
		select {
		case frame, open := <-s.frames:
			if !open {
				t.Fatalf("SSE 连接提前断开，已收到 %v", got)
			}
			if frame == sseProbeEvent {
				continue
			}
			got = append(got, frame)
			if match(frame) {
				return got
			}
		case <-deadline:
			t.Fatalf("等待目标帧超时，已收到 %v", got)
		}
	}
}

// loginAdmin returns the administrator's client and the CSRF token its writes must carry.
func (r *sseAudienceRig) loginAdmin(t *testing.T) (*http.Client, string) {
	t.Helper()
	cl := newAuthClient(t)
	resp, body := authDo(t, cl, http.MethodPost, r.server.URL+"/api/auth/login", "", map[string]string{"username": "boss", "password": "password1"})
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("管理员登录应 200，实得 %d (%s)", resp.StatusCode, body)
	}
	var session authSessionResponse
	if err := json.Unmarshal(body, &session); err != nil || session.CSRFToken == "" {
		t.Fatalf("登录响应里没有 CSRF 令牌: %s (%v)", body, err)
	}
	return cl, session.CSRFToken
}

// seedScannableLibrary creates a library holding one archive with a page, so a scan ingests a book and queues its cover.
func (r *sseAudienceRig) seedScannableLibrary(t *testing.T) database.Library {
	t.Helper()
	root := filepath.Join(t.TempDir(), "Scanned")
	seriesPath := filepath.Join(root, "Series Alpha")
	if err := os.MkdirAll(seriesPath, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := writeTestCBZ(filepath.Join(seriesPath, "Alpha 01.cbz"), map[string][]byte{"001.png": png1x1}); err != nil {
		t.Fatal(err)
	}
	lib, err := r.controller.store.CreateLibrary(context.Background(), database.CreateLibraryParams{
		Name: "Scanned", Path: root, ScanMode: "manual", ScanInterval: 60, ScanFormats: config.DefaultScanFormatsCSV,
	})
	if err != nil {
		t.Fatalf("建资料库失败: %v", err)
	}
	return lib
}

func (r *sseAudienceRig) post(t *testing.T, cl *http.Client, csrf, path string) {
	t.Helper()
	r.send(t, cl, csrf, http.MethodPost, path, nil)
}

// send performs one write that must succeed and returns its response body.
func (r *sseAudienceRig) send(t *testing.T, cl *http.Client, csrf, method, path string, body any) []byte {
	t.Helper()
	resp, data := authDo(t, cl, method, r.server.URL+path, csrf, body)
	if resp.StatusCode/100 != 2 {
		t.Fatalf("%s %s 应成功，实得 %d (%s)", method, path, resp.StatusCode, data)
	}
	return data
}

// expectOnlyRefresh asserts that the frames a reader collected are exactly one refresh with the given scope.
func expectOnlyRefresh(t *testing.T, frames []string, want map[string]any) {
	t.Helper()
	if len(frames) != 1 {
		t.Fatalf("读者收到 %q, want 恰好一帧作用域为 %v 的刷新", frames, want)
	}
	got, ok := refreshScope(t, frames[0])
	if !ok || !reflect.DeepEqual(got, want) {
		t.Fatalf("刷新帧 %q 的作用域 = %v, want %v", frames[0], got, want)
	}
}

// awaitSettled waits until the latest run under key has reached a terminal status.
func (r *sseAudienceRig) awaitSettled(t *testing.T, key string) {
	t.Helper()
	deadline := time.Now().Add(30 * time.Second)
	for {
		if taskExists(t, r.controller.taskEngine, key) && !taskIsActive(currentTask(t, r.controller.taskEngine, key).Status) {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("运行 %q 未在超时内结束", key)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

// TestScanCompletionRefreshesTheScannedLibrary: a reader's open shelves learn that the scanned library's
// catalogue and statistics changed, so its new books appear without a manual reload.
func TestScanCompletionRefreshesTheScannedLibrary(t *testing.T) {
	rig := newSSEAudienceRig(t)
	lib := rig.seedScannableLibrary(t)
	reader := openEventStream(t, rig.loginClient(t, "member"), rig.server.URL)
	reader.waitReady(t, rig.controller)

	admin, csrf := rig.loginAdmin(t)
	rig.post(t, admin, csrf, fmt.Sprintf("/api/libraries/%d/scan", lib.ID))

	frames := reader.awaitFrame(t, func(frame string) bool {
		scope, ok := refreshScope(t, frame)
		return ok && scope["library_id"] != nil
	})
	got, _ := refreshScope(t, frames[len(frames)-1])
	want := map[string]any{"library_id": float64(lib.ID), "areas": []any{"catalog", "stats"}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("扫描完成的刷新帧作用域 = %v, want %v", got, want)
	}
}

// TestReadersReceiveNoFramesWithoutAConsumer: a scan, its cover run and a thumbnail rebuild reach a reader
// only as refresh frames; the per-batch, per-cover and thumbnail announcements nobody consumed are gone.
func TestReadersReceiveNoFramesWithoutAConsumer(t *testing.T) {
	rig := newSSEAudienceRig(t)
	lib := rig.seedScannableLibrary(t)
	scanKey := fmt.Sprintf("scan_library_%d", lib.ID)
	rememberTaskKey(scanKey, libraryTask("scan_library", lib.ID, variantSole))
	coverKey := coverRunKey(lib.ID)
	rememberTaskKey("rebuild_thumbnails", systemTask("rebuild_thumbnails", variantSole))
	reader := openEventStream(t, rig.loginClient(t, "member"), rig.server.URL)
	reader.waitReady(t, rig.controller)

	admin, csrf := rig.loginAdmin(t)
	rig.post(t, admin, csrf, fmt.Sprintf("/api/libraries/%d/scan", lib.ID))
	rig.awaitSettled(t, scanKey)
	rig.awaitSettled(t, coverKey)
	rig.post(t, admin, csrf, "/api/system/rebuild-thumbnails")
	rig.awaitSettled(t, "rebuild_thumbnails")
	rig.awaitSettled(t, coverKey)

	frames := reader.collectUntilSentinel(t, rig.controller)
	if len(frames) == 0 {
		t.Fatal("读者一帧刷新都没收到：扫描完成本该通知书架")
	}
	for _, frame := range frames {
		if _, ok := refreshScope(t, frame); !ok {
			t.Errorf("读者收到了刷新帧以外的帧 %q", frame)
		}
	}
}

// TestWatchedLibraryScanRefreshesReadersWithoutAHotReloadFrame: a scan the file watcher starts refreshes
// the library like a manual one, and the watcher announces nothing of its own.
func TestWatchedLibraryScanRefreshesReadersWithoutAHotReloadFrame(t *testing.T) {
	rig := newSSEAudienceRig(t)
	lib := rig.seedScannableLibrary(t)
	watcher := rig.controller.watcher
	if watcher == nil {
		t.Skipf("file watcher unavailable: %v", rig.controller.watcherInitErr)
	}
	watcher.Start()
	if err := watcher.WatchLibrary(lib.ID, lib.Path, lib.ScanFormats); err != nil {
		t.Fatal(err)
	}
	reader := openEventStream(t, rig.loginClient(t, "member"), rig.server.URL)
	reader.waitReady(t, rig.controller)

	if err := writeTestCBZ(filepath.Join(lib.Path, "Series Alpha", "Alpha 02.cbz"), map[string][]byte{"001.png": png1x1}); err != nil {
		t.Fatal(err)
	}
	frames := reader.awaitFrame(t, func(frame string) bool {
		scope, ok := refreshScope(t, frame)
		return ok && scope["library_id"] == float64(lib.ID)
	})
	frames = append(frames, reader.collectUntilSentinel(t, rig.controller)...)
	for _, frame := range frames {
		if _, ok := refreshScope(t, frame); !ok {
			t.Errorf("监听触发的扫描让读者收到了刷新帧以外的帧 %q", frame)
		}
	}
}

// TestRunPushFramesKeepTheirWireShapeAndChain: an administrator's run frames are still
// `run_snapshot:` / `run_live:` plus the RunPush JSON, each pointing back at the previous one.
func TestRunPushFramesKeepTheirWireShapeAndChain(t *testing.T) {
	rig := newSSEAudienceRig(t)
	lib := rig.seedScannableLibrary(t)
	scanKey := fmt.Sprintf("scan_library_%d", lib.ID)
	rememberTaskKey(scanKey, libraryTask("scan_library", lib.ID, variantSole))
	admin, csrf := rig.loginAdmin(t)
	stream := openEventStream(t, admin, rig.server.URL)
	stream.waitReady(t, rig.controller)

	rig.post(t, admin, csrf, fmt.Sprintf("/api/libraries/%d/scan", lib.ID))
	rig.awaitSettled(t, scanKey)
	rig.awaitSettled(t, coverRunKey(lib.ID))
	frames := stream.collectUntilSentinel(t, rig.controller)

	var pushes []RunPush
	for _, frame := range frames {
		if _, ok := refreshScope(t, frame); ok {
			continue
		}
		name, payload, found := strings.Cut(frame, ":")
		if !found || (name != "run_snapshot" && name != "run_live") {
			t.Fatalf("管理员收到了既非刷新也非运行推送的帧 %q", frame)
		}
		var fields map[string]json.RawMessage
		if err := json.Unmarshal([]byte(payload), &fields); err != nil {
			t.Fatalf("运行推送帧的载荷不是 JSON 对象: %q (%v)", frame, err)
		}
		body := "run"
		if name == "run_live" {
			body = "live"
		}
		if len(fields) != 3 || fields["sequence"] == nil || fields["prev"] == nil || fields[body] == nil {
			t.Fatalf("%s 帧的字段应恰为 sequence、prev、%s: %q", name, body, frame)
		}
		var push RunPush
		if err := json.Unmarshal([]byte(payload), &push); err != nil {
			t.Fatal(err)
		}
		pushes = append(pushes, push)
	}
	if len(pushes) < 2 {
		t.Fatalf("一次扫描只推送了 %d 帧运行帧，用例需要至少 2 帧才谈得上链", len(pushes))
	}
	for i := 1; i < len(pushes); i++ {
		if pushes[i].Prev != pushes[i-1].Sequence {
			t.Fatalf("第 %d 帧的 prev 为 %d，上一帧的序号是 %d —— 投递链在事件流上断了", i, pushes[i].Prev, pushes[i-1].Sequence)
		}
	}
}

// TestFranchiseRebuildRefreshesEverything: a use case without a narrower scope sends a refresh that names none.
func TestFranchiseRebuildRefreshesEverything(t *testing.T) {
	rig := newSSEAudienceRig(t)
	reader := openEventStream(t, rig.loginClient(t, "member"), rig.server.URL)
	reader.waitReady(t, rig.controller)

	admin, csrf := rig.loginAdmin(t)
	rig.post(t, admin, csrf, "/api/system/rebuild-franchises")

	frames := reader.collectUntilSentinel(t, rig.controller)
	if len(frames) != 1 || frames[0] != "refresh:{}" {
		t.Fatalf("作品群重建后读者收到 %q, want 一帧 refresh:{}", frames)
	}
}

// TestSavingALibraryRefreshesItsCatalogueAndStatistics: renaming a library refreshes the shelves of that
// library and the statistics, not the pages of every other library.
func TestSavingALibraryRefreshesItsCatalogueAndStatistics(t *testing.T) {
	rig := newSSEAudienceRig(t)
	lib := rig.seedScannableLibrary(t)
	reader := openEventStream(t, rig.loginClient(t, "member"), rig.server.URL)
	reader.waitReady(t, rig.controller)

	admin, csrf := rig.loginAdmin(t)
	rig.send(t, admin, csrf, http.MethodPut, fmt.Sprintf("/api/libraries/%d", lib.ID), map[string]any{
		"name": "Renamed", "path": lib.Path, "scan_mode": "manual", "scan_interval": lib.ScanInterval, "scan_formats": lib.ScanFormats,
	})

	expectOnlyRefresh(t, reader.collectUntilSentinel(t, rig.controller), map[string]any{"library_id": float64(lib.ID), "areas": []any{"catalog", "stats"}})
}

// TestDeletingALibraryRefreshesItsCatalogueStatisticsAndReviews: the deleted library's shelves, the
// statistics and the review queues, which drop the library's pending reviews, learn it is gone.
func TestDeletingALibraryRefreshesItsCatalogueStatisticsAndReviews(t *testing.T) {
	rig := newSSEAudienceRig(t)
	lib := rig.seedScannableLibrary(t)
	reader := openEventStream(t, rig.loginClient(t, "member"), rig.server.URL)
	reader.waitReady(t, rig.controller)

	admin, csrf := rig.loginAdmin(t)
	rig.send(t, admin, csrf, http.MethodDelete, fmt.Sprintf("/api/libraries/%d", lib.ID), nil)

	expectOnlyRefresh(t, reader.collectUntilSentinel(t, rig.controller), map[string]any{"library_id": float64(lib.ID), "areas": []any{"catalog", "stats", "reviews"}})
}

// TestExternalLibraryScanRefreshesItsLibrary: when the scan of an external library finishes, the pages of
// the library it belongs to learn their transfer coverage changed; other libraries are left alone.
func TestExternalLibraryScanRefreshesItsLibrary(t *testing.T) {
	rig := newSSEAudienceRig(t)
	lib := rig.seedScannableLibrary(t)
	reader := openEventStream(t, rig.loginClient(t, "member"), rig.server.URL)
	reader.waitReady(t, rig.controller)

	admin, csrf := rig.loginAdmin(t)
	rig.send(t, admin, csrf, http.MethodPost, fmt.Sprintf("/api/libraries/%d/external-libraries/session", lib.ID), map[string]string{"external_path": t.TempDir()})

	frames := reader.awaitFrame(t, func(frame string) bool { _, ok := refreshScope(t, frame); return ok })
	expectOnlyRefresh(t, frames, map[string]any{"library_id": float64(lib.ID)})
}

// catalogueWriteRig is a reader watching /api/events while the administrator writes to two libraries:
// Alpha holds series a1 and a2, Beta holds b1.
type catalogueWriteRig struct {
	*sseAudienceRig
	reader      *eventStream
	admin       *http.Client
	csrf        string
	alpha, beta database.Library
	a1, a2, b1  database.Series
}

func newCatalogueWriteRig(t *testing.T) *catalogueWriteRig {
	t.Helper()
	rig := &catalogueWriteRig{sseAudienceRig: newSSEAudienceRig(t)}
	rig.alpha, rig.beta = rig.library(t, "Alpha"), rig.library(t, "Beta")
	rig.a1, rig.a2, rig.b1 = rig.series(t, rig.alpha, "a1"), rig.series(t, rig.alpha, "a2"), rig.series(t, rig.beta, "b1")
	rig.reader = openEventStream(t, rig.loginClient(t, "member"), rig.server.URL)
	rig.reader.waitReady(t, rig.controller)
	rig.admin, rig.csrf = rig.loginAdmin(t)
	return rig
}

func (r *catalogueWriteRig) library(t *testing.T, name string) database.Library {
	t.Helper()
	lib, err := r.controller.store.CreateLibrary(context.Background(), database.CreateLibraryParams{Name: name, Path: t.TempDir(), ScanMode: "none", ScanFormats: config.DefaultScanFormatsCSV})
	if err != nil {
		t.Fatalf("建资料库 %q 失败: %v", name, err)
	}
	return lib
}

func (r *catalogueWriteRig) series(t *testing.T, lib database.Library, name string) database.Series {
	t.Helper()
	series, err := r.controller.store.CreateSeries(context.Background(), database.CreateSeriesParams{LibraryID: lib.ID, Name: name, Path: filepath.Join(lib.Path, name), NameInitial: "A"})
	if err != nil {
		t.Fatalf("建系列 %q 失败: %v", name, err)
	}
	return series
}

// propose queues a pending proposal of a new title and summary for series and answers its ID.
func (r *catalogueWriteRig) propose(t *testing.T, series database.Series) int64 {
	t.Helper()
	queued, err := r.controller.proposals.Queue(context.Background(), series, &metadata.SeriesMetadata{
		Provider: "bangumi", Title: "Proposed " + series.Name, Summary: "Proposed summary", Confidence: 0.8,
	}, "bangumi", series.Name, proposal.QueueOptions{})
	if err != nil || queued.Status != proposal.QueueQueued {
		t.Fatalf("入队 %q 的提案：status=%q err=%v", series.Name, queued.Status, err)
	}
	return queued.Proposal.ID
}

// decide applies or rejects a proposal behind every reader's back: the proposal service publishes
// nothing, so the case starts from a decided proposal without a refresh of its own.
func (r *catalogueWriteRig) decide(t *testing.T, id int64, apply bool) {
	t.Helper()
	if apply {
		if out, err := r.controller.proposals.Apply(context.Background(), id, proposal.ApplyModeAll); err != nil || out.Status != proposal.ApplyApplied {
			t.Fatalf("应用提案 %d：status=%q err=%v", id, out.Status, err)
		}
		return
	}
	if out, err := r.controller.proposals.Reject(context.Background(), id); err != nil || out.Status != proposal.RejectRejected {
		t.Fatalf("拒绝提案 %d：status=%q err=%v", id, out.Status, err)
	}
}

// write performs one administrator write and answers its status.
func (r *catalogueWriteRig) write(t *testing.T, method, path string, body any) int {
	t.Helper()
	resp, _ := authDo(t, r.admin, method, r.server.URL+path, r.csrf, body)
	return resp.StatusCode
}

// writeScope is the refresh scope a write announces for one library, and for one series when seriesID
// is not 0.
func writeScope(libraryID, seriesID int64, areas ...any) map[string]any {
	scope := map[string]any{"library_id": float64(libraryID), "areas": areas}
	if seriesID != 0 {
		scope["series_id"] = float64(seriesID)
	}
	return scope
}

// TestCatalogueWritesRefreshWhatTheyChanged: a write that commits tells every reader's open pages which
// libraries' catalogue it changed, and the review queues when it decided proposals (rejecting them
// changes only the review queues); a write that commits nothing announces nothing.
func TestCatalogueWritesRefreshWhatTheyChanged(t *testing.T) {
	for _, tc := range []struct {
		name string
		// write performs the write and answers its status, the status it must have, and the scopes the
		// reader must receive, in order.
		write func(t *testing.T, r *catalogueWriteRig) (status, wantStatus int, want []map[string]any)
	}{
		{
			name: "保存系列元数据，带该系列与所属资料库",
			write: func(t *testing.T, r *catalogueWriteRig) (int, int, []map[string]any) {
				status := r.write(t, http.MethodPut, fmt.Sprintf("/api/series/info/%d", r.a1.ID), map[string]any{"title": "Renamed"})
				return status, http.StatusOK, []map[string]any{writeScope(r.alpha.ID, r.a1.ID, "catalog")}
			},
		},
		{
			name: "版本过期被拒的保存不推送",
			write: func(t *testing.T, r *catalogueWriteRig) (int, int, []map[string]any) {
				status := r.write(t, http.MethodPut, fmt.Sprintf("/api/series/info/%d", r.a1.ID), map[string]any{"title": "Renamed", "expected_version": "stale"})
				return status, http.StatusConflict, nil
			},
		},
		{
			name: "批量收藏，每个写到的资料库各一帧",
			write: func(t *testing.T, r *catalogueWriteRig) (int, int, []map[string]any) {
				status := r.write(t, http.MethodPost, "/api/series/bulk-update", map[string]any{"series_ids": []int64{r.a1.ID, r.b1.ID, r.a2.ID}, "is_favorite": true})
				return status, http.StatusOK, []map[string]any{writeScope(r.alpha.ID, 0, "catalog"), writeScope(r.beta.ID, 0, "catalog")}
			},
		},
		{
			name: "批量收藏中途失败，已写到的资料库照样推送",
			write: func(t *testing.T, r *catalogueWriteRig) (int, int, []map[string]any) {
				if _, err := r.controller.store.DB().Exec(fmt.Sprintf("CREATE TRIGGER reject_favorite BEFORE UPDATE OF is_favorite ON series WHEN NEW.id = %d BEGIN SELECT RAISE(ABORT, 'rejected'); END", r.b1.ID)); err != nil {
					t.Fatal(err)
				}
				status := r.write(t, http.MethodPost, "/api/series/bulk-update", map[string]any{"series_ids": []int64{r.a1.ID, r.b1.ID, r.a2.ID}, "is_favorite": true})
				return status, http.StatusInternalServerError, []map[string]any{writeScope(r.alpha.ID, 0, "catalog")}
			},
		},
		{
			name: "不带收藏标记的批量更新什么也没写，不推送",
			write: func(t *testing.T, r *catalogueWriteRig) (int, int, []map[string]any) {
				status := r.write(t, http.MethodPost, "/api/series/bulk-update", map[string]any{"series_ids": []int64{r.a1.ID}})
				return status, http.StatusOK, nil
			},
		},
		{
			name: "批量应用提案，每个写到的资料库各一帧，带 reviews",
			write: func(t *testing.T, r *catalogueWriteRig) (int, int, []map[string]any) {
				ids := []int64{r.propose(t, r.a1), r.propose(t, r.b1), r.propose(t, r.a2)}
				status := r.write(t, http.MethodPost, "/api/metadata/reviews/bulk-apply", MetadataReviewBatch{ReviewIDs: ids})
				return status, http.StatusOK, []map[string]any{writeScope(r.alpha.ID, 0, "catalog", "reviews"), writeScope(r.beta.ID, 0, "catalog", "reviews")}
			},
		},
		{
			name: "只应用了一部分的提案也推送",
			write: func(t *testing.T, r *catalogueWriteRig) (int, int, []map[string]any) {
				id := r.propose(t, r.b1)
				lockSeriesFields(t, r.controller.store, r.b1.ID, "title")
				status := r.write(t, http.MethodPost, "/api/metadata/reviews/bulk-apply", MetadataReviewBatch{ReviewIDs: []int64{id}})
				return status, http.StatusOK, []map[string]any{writeScope(r.beta.ID, 0, "catalog", "reviews")}
			},
		},
		{
			name: "一条也没写成的批量应用不推送",
			write: func(t *testing.T, r *catalogueWriteRig) (int, int, []map[string]any) {
				locked := r.propose(t, r.a1)
				lockSeriesFields(t, r.controller.store, r.a1.ID, "title,summary")
				preempted := r.propose(t, r.b1)
				if status := r.write(t, http.MethodPost, fmt.Sprintf("/api/metadata/reviews/%d/reject", preempted), nil); status != http.StatusOK {
					t.Fatalf("拒绝提案应 200，实得 %d", status)
				}
				r.reader.collectUntilSentinel(t, r.controller)
				resp, body := authDo(t, r.admin, http.MethodPost, r.server.URL+"/api/metadata/reviews/bulk-apply", r.csrf, MetadataReviewBatch{ReviewIDs: []int64{locked, preempted, 999999}})
				var batch MetadataReviewBatchResult
				if err := json.Unmarshal(body, &batch); err != nil {
					t.Fatalf("解析批量应用的答复 %s: %v", body, err)
				}
				if len(batch.Applied)+len(batch.Partial) != 0 || len(batch.Skipped) != 1 || len(batch.Conflict) != 1 || len(batch.Failed) != 1 {
					t.Fatalf("批量应用的分桶 = %+v，用例需要跳过、被抢先、失败各一条", batch)
				}
				return resp.StatusCode, http.StatusOK, nil
			},
		},
		{
			name: "单条应用提案，带该系列与所属资料库，带 reviews",
			write: func(t *testing.T, r *catalogueWriteRig) (int, int, []map[string]any) {
				status := r.write(t, http.MethodPost, fmt.Sprintf("/api/metadata/reviews/%d/apply", r.propose(t, r.b1)), nil)
				return status, http.StatusOK, []map[string]any{writeScope(r.beta.ID, r.b1.ID, "catalog", "reviews")}
			},
		},
		{
			name: "单条应用只应用了一部分也推送",
			write: func(t *testing.T, r *catalogueWriteRig) (int, int, []map[string]any) {
				id := r.propose(t, r.a2)
				lockSeriesFields(t, r.controller.store, r.a2.ID, "title")
				status := r.write(t, http.MethodPost, fmt.Sprintf("/api/metadata/reviews/%d/apply", id), nil)
				return status, http.StatusOK, []map[string]any{writeScope(r.alpha.ID, r.a2.ID, "catalog", "reviews")}
			},
		},
		{
			name: "字段全被锁、一个也没写的单条应用不推送",
			write: func(t *testing.T, r *catalogueWriteRig) (int, int, []map[string]any) {
				id := r.propose(t, r.a1)
				lockSeriesFields(t, r.controller.store, r.a1.ID, "title,summary")
				status := r.write(t, http.MethodPost, fmt.Sprintf("/api/metadata/reviews/%d/apply", id), nil)
				return status, http.StatusOK, nil
			},
		},
		{
			name: "已被拒绝的提案再应用被拒，不推送",
			write: func(t *testing.T, r *catalogueWriteRig) (int, int, []map[string]any) {
				id := r.propose(t, r.a1)
				r.decide(t, id, false)
				status := r.write(t, http.MethodPost, fmt.Sprintf("/api/metadata/reviews/%d/apply", id), nil)
				return status, http.StatusConflict, nil
			},
		},
		{
			name: "批量编辑，每个写到的资料库各一帧",
			write: func(t *testing.T, r *catalogueWriteRig) (int, int, []map[string]any) {
				status := r.write(t, http.MethodPost, "/api/series/bulk-edit", map[string]any{"series_ids": []int64{r.a1.ID, r.b1.ID, r.a2.ID, 999999}, "add_tags": []string{"Edited"}})
				return status, http.StatusOK, []map[string]any{writeScope(r.alpha.ID, 0, "catalog"), writeScope(r.beta.ID, 0, "catalog")}
			},
		},
		{
			name: "批量编辑失败整体回滚，不推送",
			write: func(t *testing.T, r *catalogueWriteRig) (int, int, []map[string]any) {
				if _, err := r.controller.store.DB().Exec(fmt.Sprintf("CREATE TRIGGER reject_tag BEFORE INSERT ON series_tags WHEN NEW.series_id = %d BEGIN SELECT RAISE(ABORT, 'rejected'); END", r.b1.ID)); err != nil {
					t.Fatal(err)
				}
				status := r.write(t, http.MethodPost, "/api/series/bulk-edit", map[string]any{"series_ids": []int64{r.a1.ID, r.b1.ID}, "add_tags": []string{"Edited"}})
				return status, http.StatusInternalServerError, nil
			},
		},
		{
			name: "拒绝单条提案只刷新审核，带该系列与所属资料库",
			write: func(t *testing.T, r *catalogueWriteRig) (int, int, []map[string]any) {
				status := r.write(t, http.MethodPost, fmt.Sprintf("/api/metadata/reviews/%d/reject", r.propose(t, r.b1)), nil)
				return status, http.StatusOK, []map[string]any{writeScope(r.beta.ID, r.b1.ID, "reviews")}
			},
		},
		{
			name: "已被应用的提案再拒绝被拒，不推送",
			write: func(t *testing.T, r *catalogueWriteRig) (int, int, []map[string]any) {
				id := r.propose(t, r.a1)
				r.decide(t, id, true)
				status := r.write(t, http.MethodPost, fmt.Sprintf("/api/metadata/reviews/%d/reject", id), nil)
				return status, http.StatusConflict, nil
			},
		},
		{
			name: "批量拒绝，每个拒绝到的资料库各一帧，只刷新审核",
			write: func(t *testing.T, r *catalogueWriteRig) (int, int, []map[string]any) {
				ids := []int64{r.propose(t, r.a1), r.propose(t, r.b1), r.propose(t, r.a2), 999999}
				status := r.write(t, http.MethodPost, "/api/metadata/reviews/bulk-reject", MetadataReviewBatch{ReviewIDs: ids})
				return status, http.StatusOK, []map[string]any{writeScope(r.alpha.ID, 0, "reviews"), writeScope(r.beta.ID, 0, "reviews")}
			},
		},
		{
			name: "一条也没拒成的批量拒绝不推送",
			write: func(t *testing.T, r *catalogueWriteRig) (int, int, []map[string]any) {
				decided := r.propose(t, r.a1)
				r.decide(t, decided, true)
				resp, body := authDo(t, r.admin, http.MethodPost, r.server.URL+"/api/metadata/reviews/bulk-reject", r.csrf, MetadataReviewBatch{ReviewIDs: []int64{decided, 999999}})
				var batch MetadataReviewBatchResult
				if err := json.Unmarshal(body, &batch); err != nil {
					t.Fatalf("解析批量拒绝的答复 %s: %v", body, err)
				}
				if len(batch.Rejected) != 0 || len(batch.Conflict) != 1 || len(batch.Failed) != 1 {
					t.Fatalf("批量拒绝的分桶 = %+v，用例需要被抢先、失败各一条", batch)
				}
				return resp.StatusCode, http.StatusOK, nil
			},
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			rig := newCatalogueWriteRig(t)
			status, wantStatus, want := tc.write(t, rig)
			if status != wantStatus {
				t.Fatalf("写入状态 = %d, want %d", status, wantStatus)
			}
			frames := rig.reader.collectUntilSentinel(t, rig.controller)
			got := make([]map[string]any, 0, len(frames))
			for _, frame := range frames {
				scope, ok := refreshScope(t, frame)
				if !ok {
					t.Fatalf("读者收到了刷新帧以外的帧 %q", frame)
				}
				got = append(got, scope)
			}
			if want == nil {
				want = []map[string]any{}
			}
			if !reflect.DeepEqual(got, want) {
				t.Fatalf("读者收到的刷新作用域 = %v, want %v", got, want)
			}
		})
	}
}

func TestSmartShelfWritesRefreshReaders(t *testing.T) {
	rig := newSSEAudienceRig(t)
	lib := rig.seedScannableLibrary(t)
	reader := openEventStream(t, rig.loginClient(t, "member"), rig.server.URL)
	reader.waitReady(t, rig.controller)
	admin, csrf := rig.loginAdmin(t)
	want := map[string]any{"areas": []any{"collections"}}
	body := rig.send(t, admin, csrf, http.MethodPost, smartFiltersPath(lib.ID), map[string]any{"name": "Shelf", "readState": "unread"})
	var shelf SmartFilter
	if err := json.Unmarshal(body, &shelf); err != nil {
		t.Fatal(err)
	}
	expectOnlyRefresh(t, reader.collectUntilSentinel(t, rig.controller), want)
	rig.send(t, admin, csrf, http.MethodPut, smartFilterPath(shelf.ID), map[string]any{"name": "Finished", "readState": "completed"})
	expectOnlyRefresh(t, reader.collectUntilSentinel(t, rig.controller), want)
	rig.send(t, admin, csrf, http.MethodDelete, smartFilterPath(shelf.ID), nil)
	expectOnlyRefresh(t, reader.collectUntilSentinel(t, rig.controller), want)
}
