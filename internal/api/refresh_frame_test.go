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
