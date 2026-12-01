// 本文件是业务回归测试，守「书的字节读不出来时，失败必须可诊断」这条契约。
// 现场是一块外置盘被拔掉：整个资料库的书全部取页失败，而响应与日志都说不出是哪个盘掉了。
// 四个分类（存储离线 / 单文件缺失 / 路径不可读 / 归档不可读）经真实路由表答出的拒绝（code、状态码、
// 详情与中英文案）与服务端日志都在这里锁死，正常取页不退化也一并守住。

package api

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"runtime"
	"strconv"
	"sync"
	"testing"

	"yomifolio/internal/database"
)

// storageLogCapture records the server's log lines while the route server answers on its own
// goroutines.
type storageLogCapture struct {
	mu      sync.Mutex
	records []slog.Record
}

func (h *storageLogCapture) Enabled(context.Context, slog.Level) bool { return true }
func (h *storageLogCapture) WithAttrs([]slog.Attr) slog.Handler       { return h }
func (h *storageLogCapture) WithGroup(string) slog.Handler            { return h }
func (h *storageLogCapture) Handle(_ context.Context, record slog.Record) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.records = append(h.records, record.Clone())
	return nil
}

// captureStorageLog swaps the default logger for a capture until the test ends.
func captureStorageLog(t testing.TB) *storageLogCapture {
	t.Helper()
	capture := &storageLogCapture{}
	previous := slog.Default()
	slog.SetDefault(slog.New(capture))
	t.Cleanup(func() { slog.SetDefault(previous) })
	return capture
}

// failureLine returns the attributes of the first storage failure line the server logged.
func (h *storageLogCapture) failureLine() (map[string]string, bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, record := range h.records {
		if record.Message != storageFailureLogMessage {
			continue
		}
		attrs := map[string]string{}
		record.Attrs(func(a slog.Attr) bool {
			attrs[a.Key] = a.Value.String()
			return true
		})
		return attrs, true
	}
	return nil, false
}

// storageReader is a regular account reading through the fixture's full route table, as the reader
// and the offline download do.
func storageReader(t *testing.T, c *apiFixture, store database.Store) *routeSession {
	t.Helper()
	mkTestUser(t, store, "reader", database.RoleRegular)
	return newRouteServer(t, c).signIn("reader")
}

// TestStorageOfflineIsOneRefusalOnEveryByteRoute: a library whose disk was unplugged answers the
// page list, a page image and the whole-book download alike, naming the library to plug back in.
func TestStorageOfflineIsOneRefusalOnEveryByteRoute(t *testing.T) {
	c, store, _, rootDir := newTestController(t)
	lib, _, book := seedBookFixture(t, store, rootDir, "dmzj", "Series Alpha", "Alpha 01.cbz", 12)
	reader := storageReader(t, c, store)
	if err := os.RemoveAll(lib.Path); err != nil {
		t.Fatal(err)
	}
	id := strconv.FormatInt(book.ID, 10)

	for _, path := range []string{"/api/pages/" + id, "/api/pages/" + id + "/1", "/api/books/" + id + "/file"} {
		got := reader.refused(http.MethodGet, path, nil, http.StatusServiceUnavailable, "storage_offline")
		if retry := got.Header.Get("Retry-After"); retry != "30" {
			t.Errorf("%s: Retry-After %q, want 30", path, retry)
		}
		if got.Body["library_id"] != float64(lib.ID) || got.Body["library_name"] != "dmzj" || got.Body["library_path"] != lib.Path || got.Body["path"] != book.Path {
			t.Errorf("%s: the refusal must name the library and the book: %v", path, got.Body)
		}
		if _, ok := got.Body["reason"]; ok {
			t.Errorf("%s: code took the place of reason: %v", path, got.Body)
		}
		if got.ZH != "这本书所在的存储现在读不到。它可能已被拔出、盘符变了或网络路径断开，把它接回来再重试。" ||
			got.EN != "The storage holding this book cannot be reached right now. It may be unplugged, remounted under another drive letter or disconnected from the network; reconnect it and try again." {
			t.Errorf("%s: messages %q / %q", path, got.ZH, got.EN)
		}
	}
}

// TestStorageFailureLeavesOneDiagnosableLogLine: the operator reads which library and which path
// failed, on which route, off one log line.
func TestStorageFailureLeavesOneDiagnosableLogLine(t *testing.T) {
	c, store, _, rootDir := newTestController(t)
	lib, _, book := seedBookFixture(t, store, rootDir, "dmzj", "Series Alpha", "Alpha 01.cbz", 12)
	reader := storageReader(t, c, store)
	capture := captureStorageLog(t)
	if err := os.RemoveAll(lib.Path); err != nil {
		t.Fatal(err)
	}

	reader.call(http.MethodGet, "/api/pages/"+strconv.FormatInt(book.ID, 10), nil, http.StatusServiceUnavailable, nil)

	attrs, ok := capture.failureLine()
	if !ok {
		t.Fatal("no storage failure line was logged")
	}
	if attrs["code"] != "storage_offline" || attrs["library_name"] != "dmzj" || attrs["library_path"] != lib.Path || attrs["path"] != book.Path || attrs["op"] != "list_pages" {
		t.Fatalf("log line %v", attrs)
	}
}

// TestStorageFailureTellsAMissingFileFromABrokenArchive: with the disk in place, a book gone from
// it and a book whose archive cannot be read are told apart, and neither is called offline.
func TestStorageFailureTellsAMissingFileFromABrokenArchive(t *testing.T) {
	c, store, _, rootDir := newTestController(t)
	_, _, missing := seedBookFixture(t, store, rootDir, "bilicomic", "Series Beta", "Beta 01.cbz", 5)
	_, _, broken := seedBookFixture(t, store, rootDir, "manga", "Series Gamma", "Gamma 01.cbz", 3)
	if err := os.WriteFile(broken.Path, []byte("this is not a zip archive at all"), 0o644); err != nil {
		t.Fatal(err)
	}
	reader := storageReader(t, c, store)
	missingID := strconv.FormatInt(missing.ID, 10)

	for _, path := range []string{"/api/pages/" + missingID, "/api/books/" + missingID + "/file"} {
		got := reader.refused(http.MethodGet, path, nil, http.StatusNotFound, "file_missing")
		if got.Body["path"] != missing.Path || got.Header.Get("Retry-After") != "" {
			t.Errorf("%s: %v %v", path, got.Body, got.Header)
		}
		if got.ZH != "这本书的文件已经不在磁盘上了。它可能被移动、改名或删除，重新扫描资料库即可让记录跟上。" ||
			got.EN != "This book is no longer on disk. It may have been moved, renamed or deleted; rescan the library to bring the records up to date." {
			t.Errorf("%s: messages %q / %q", path, got.ZH, got.EN)
		}
	}

	got := reader.refused(http.MethodGet, "/api/pages/"+strconv.FormatInt(broken.ID, 10), nil, http.StatusUnprocessableEntity, "archive_unreadable")
	if got.Body["path"] != broken.Path {
		t.Errorf("archive refusal %v", got.Body)
	}
	if got.ZH != "这本书的归档打不开，可能已损坏、被加密或里面没有页。" ||
		got.EN != "This archive cannot be opened; it may be corrupted, encrypted or contain no pages." {
		t.Errorf("archive messages %q / %q", got.ZH, got.EN)
	}
}

// TestStorageRoutesServeReadableBooksAsBefore: the classification only answers failures; a book
// whose bytes are there still lists its pages and downloads whole.
func TestStorageRoutesServeReadableBooksAsBefore(t *testing.T) {
	c, store, _, rootDir := newTestController(t)
	_, _, paged := seedBookFixture(t, store, rootDir, "ok-lib", "Series Delta", "Delta 01.cbz", 0)
	seedBookArchivePages(t, c, paged, []byte("page-one"), []byte("page-two"))
	_, _, whole := seedBookFixture(t, store, rootDir, "ok-lib-2", "Series Epsilon", "Epsilon 01.cbz", 0)
	payload := []byte("PK\x03\x04 whole book bytes")
	if err := os.WriteFile(whole.Path, payload, 0o644); err != nil {
		t.Fatal(err)
	}
	reader := storageReader(t, c, store)

	var pages []struct {
		Number int64 `json:"number"`
	}
	reader.call(http.MethodGet, "/api/pages/"+strconv.FormatInt(paged.ID, 10), nil, http.StatusOK, &pages)
	if len(pages) != 2 || pages[0].Number != 1 || pages[1].Number != 2 {
		t.Fatalf("pages %+v", pages)
	}
	body := reader.call(http.MethodGet, "/api/books/"+strconv.FormatInt(whole.ID, 10)+"/file", nil, http.StatusOK, nil)
	if string(body) != string(payload) {
		t.Fatalf("downloaded %q", body)
	}
}

// TestDiagnoseStorageFailureKeepsAmbiguousErrorsOutOfMissing 守 rehome.go 立下的判定原则：
// 只有明确的 IsNotExist 才算「消失」。权限错误不能被算成文件被删。
func TestDiagnoseStorageFailureKeepsAmbiguousErrorsOutOfMissing(t *testing.T) {
	// 这条用例要的前提是「路径确实在，但 Stat 只能得到权限错误」，它靠关掉父目录的执行位来造。
	// 两种环境造不出这个前提，跳过的是夹具而非被测契约：
	//   - root 绕过目录权限位，Stat 照样成功；
	//   - Windows 的 os.Chmod 只翻 FILE_ATTRIBUTE_READONLY 这一个属性位
	//     （syscall.Chmod 见 $GOROOT/src/syscall/syscall_windows.go），既不碰 ACL，
	//     也摘不掉目录的穿越权限，因此关不掉「进得去这个目录」。
	// Windows 上的分类逻辑本身是对的：真的访问被拒时 GetFileAttributesEx 返回 ERROR_ACCESS_DENIED，
	// 而 syscall.Errno.Is 把它归到 ErrPermission、不在 ErrNotExist 那一组里，
	// 于是 os.IsNotExist 为 false，仍旧答 path_unreadable。
	if os.Geteuid() == 0 {
		t.Skip("root 绕过目录权限位，无法构造权限错误")
	}
	if runtime.GOOS == "windows" {
		t.Skip("Windows 的 os.Chmod 只切只读属性、摘不掉目录穿越权限，无法构造权限错误")
	}
	controller, store, _, rootDir := newTestController(t)
	lib, series, book := seedBookFixture(t, store, rootDir, "perm-lib", "Series Locked", "Locked 01.cbz", 4)

	// 书的字节必须真的写到盘上：否则「权限错误」只是父目录挡住了穿越、把「文件不存在」盖住的假象，
	// 一旦换到不挡穿越的平台，Stat 就会如实报 IsNotExist，这条用例便会连前提一起塌掉。
	if err := os.WriteFile(book.Path, []byte("PK\x03\x04 locked"), 0o644); err != nil {
		t.Fatalf("write book file failed: %v", err)
	}

	// 关掉系列目录的执行位：库根仍可 Stat，书的路径却只能得到权限错误而非 IsNotExist。
	if err := os.Chmod(series.Path, 0o000); err != nil {
		t.Fatalf("chmod series dir failed: %v", err)
	}
	t.Cleanup(func() { _ = os.Chmod(series.Path, 0o755) })

	// 先把前提本身钉死：Stat 必须是「出错了，但不是 IsNotExist」。
	// 前提立不住的话后面的断言就算过了也没有意义，这里要立刻报出来。
	if _, statErr := os.Stat(book.Path); statErr == nil || os.IsNotExist(statErr) {
		t.Fatalf("用例前提没立住：期望一个非 IsNotExist 的 Stat 错误，实际 %v", statErr)
	}

	got := storageReader(t, controller, store).refused(http.MethodGet, "/api/pages/"+strconv.FormatInt(book.ID, 10), nil, http.StatusInternalServerError, "path_unreadable")
	if got.Body["library_id"] != float64(lib.ID) || got.Body["path"] != book.Path {
		t.Fatalf("refusal %v", got.Body)
	}
	if got.ZH != "这本书的文件读不出来（权限或磁盘错误）。请检查服务进程对该路径的访问权限。" ||
		got.EN != "This book cannot be read (permission or disk error). Check that the server process may access that path." {
		t.Fatalf("messages %q / %q", got.ZH, got.EN)
	}
}
