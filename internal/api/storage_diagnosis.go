// 取页清单、取页图、整卷下载三条端点共用的失败分类：读不到书的字节时，
// 把「整块存储离线」「这一本没了」「路径读不出来」「归档打不开」分开，
// 各自是一条共享拒绝（code、状态码、详情），另留一条可诊断日志。
// 封面不在其列——它读的是缓存目录里的缩略图，不随藏书所在的卷一起掉线。

package api

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
)

// 「读不到书的字节」的四种分类，各是一条共享拒绝（sharedRefusals）。前端按 code 选提示文案，
// 运维按 code 读日志。
//
// 分类顺序即探测顺序，且不可颠倒：存储离线时库内**每一条**路径都会看起来不存在，
// 先探测资料库根目录才能把「整块盘掉了」与「这一本被删了」分开——这与
// scanner.CleanupLibrary 判定整库误判用的是同一条依据。
var (
	// errStorageOffline 是资料库根目录整个不可达：拔盘、盘符漂移、UNC 断连。答 503 加 Retry-After：
	// 服务本身没坏，插回盘即恢复，客户端与缓存应把它当可重试的临时故障。
	errStorageOffline = errors.New("library storage unreachable")
	// errBookFileMissing 是库根可达、这一条路径确证不存在（os.IsNotExist）。答 404：库里的记录是陈的。
	errBookFileMissing = errors.New("book file missing on disk")
	// errBookPathUnreadable 是路径 Stat 出了 IsNotExist 之外的错：权限、瞬时 IO。答 500，该进错误看板。
	// 单列一类而不并入 file_missing，是因为 rehome.go 立下的原则——只有明确的
	// IsNotExist 才算「消失」，把权限/IO 错误说成「文件没了」会误导用户去恢复文件。
	errBookPathUnreadable = errors.New("book path unreadable")
	// errArchiveUnreadable 是文件在、盘也在，但归档打不开或读不出页：损坏、加密、空归档。答 422：
	// 重试不会好转，也不该让运维去查服务器。
	errArchiveUnreadable = errors.New("book archive unreadable")
)

// storageFailureLogMessage 是这类失败在服务端日志里的唯一 msg，便于运维直接过滤。
const storageFailureLogMessage = "Book storage read failed"

// storageOfflineRetryAfter 是存储离线时给客户端的重试提示（秒）。插回盘属于人工操作，
// 给一个不会把服务器打穿、又不至于让用户干等的量级。
const storageOfflineRetryAfter = 30

// StorageFailure 是四条存储故障拒绝共同的详情：读不到的是哪个资料库里的哪一本书。
// 资料库名与路径让提示能说出「哪个盘掉了」，因此它对普通用户也不脱敏（hostPathExemptTypes）。
type StorageFailure struct {
	LibraryID   int64  `json:"library_id"`
	LibraryName string `json:"library_name"`
	LibraryPath string `json:"library_path"`
	Path        string `json:"path"`
}

// storageFailureDetail 从被拒的错误里读出 StorageFailure。
var storageFailureDetail = detailOf(func(f *storageFailure) StorageFailure { return f.detail })

// storageTarget 是一次读取所指向的书，三条内容端点共用同一套诊断判定。
type storageTarget struct {
	BookID    int64
	LibraryID int64
	Path      string
}

func storageTargetFromSource(source bookPageSource) storageTarget {
	return storageTarget{BookID: source.ID, LibraryID: source.LibraryID, Path: source.Path}
}

// storageFailure 是一次已经分好类的读取失败：class 是四个分类哨兵之一，cause 只进日志。
type storageFailure struct {
	class  error
	bookID int64
	detail StorageFailure
	cause  error
}

func (f *storageFailure) Error() string {
	return fmt.Sprintf("%v: %s: %v", f.class, f.detail.Path, f.cause)
}

// Unwrap 只交出分类：拒绝表按它认出这一行，底层错误不参与匹配。
func (f *storageFailure) Unwrap() error { return f.class }

// diagnoseStorageFailure 把一个「读不到字节」的错误分到四类之一。
//
// cause 只作为日志证据保留，不参与判定：底层错误的措辞随归档库、平台而变，
// 而磁盘现状是可以当场探测的。探测顺序见分类哨兵的说明。
func (c *contentHTTP) diagnoseStorageFailure(ctx context.Context, target storageTarget, cause error) *storageFailure {
	failure := &storageFailure{
		class:  errArchiveUnreadable,
		bookID: target.BookID,
		detail: StorageFailure{LibraryID: target.LibraryID, Path: target.Path},
		cause:  cause,
	}

	if target.LibraryID > 0 {
		if library, err := c.store.GetLibrary(ctx, target.LibraryID); err == nil {
			failure.detail.LibraryName = library.Name
			failure.detail.LibraryPath = library.Path
			// 任何 Stat 错误或「不是目录」都算不可达：拔盘、盘符漂移与 UNC 断连
			// 在各平台上给出的 errno 并不一致，只有「拿不到一个目录」是稳定信号。
			if info, statErr := os.Stat(library.Path); statErr != nil || !info.IsDir() {
				failure.class = errStorageOffline
				if statErr != nil {
					failure.cause = statErr
				}
				return failure
			}
		}
	}

	if _, statErr := os.Stat(target.Path); statErr != nil {
		if os.IsNotExist(statErr) {
			failure.class = errBookFileMissing
		} else {
			failure.class = errBookPathUnreadable
		}
		failure.cause = statErr
	}
	return failure
}

// storageFailureOf 给一次读不到字节的失败分类，记一条可诊断日志，并把它作为路由要答的错误交回：
// 类型化路由直接返回它，二进制路由经 writeStorageFailure 写出，两边答的是同一条共享拒绝。
// op 标识出错的端点（list_pages / page_image / download_book），日志里据此还原用户当时在做什么。
func (c *contentHTTP) storageFailureOf(ctx context.Context, target storageTarget, cause error, op string) error {
	failure := c.diagnoseStorageFailure(ctx, target, cause)
	row, _ := refusalFor(nil, failure)
	slog.ErrorContext(ctx, storageFailureLogMessage,
		"op", op,
		"code", row.code,
		"status", row.status,
		"book_id", failure.bookID,
		"library_id", failure.detail.LibraryID,
		"library_name", failure.detail.LibraryName,
		"library_path", failure.detail.LibraryPath,
		"path", failure.detail.Path,
		"error", failure.cause,
	)
	return failure
}

// writeStorageFailure 是二进制路由（以及尚未迁移的页清单）的写出处：分类、记日志，再按共享拒绝答复。
func (c *contentHTTP) writeStorageFailure(w http.ResponseWriter, r *http.Request, target storageTarget, cause error, op string) {
	writeRefusal(w, r, nil, c.storageFailureOf(r.Context(), target, cause, op))
}
