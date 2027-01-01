// 本文件属于后端 HTTP API 层，负责“重复文件”检测与安全移除工作流。
// 它按 file_hash 分组列出内容相同的书籍；移除仅“从库中删除记录”，可选把原文件移入回收站目录，
// 绝不硬删源文件（安全策略）。维护时应关注：移动失败即不删记录以避免孤儿、跨盘移动回退为复制+删除。

package api

import (
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strconv"

	"github.com/go-chi/chi/v5"
)

// mountBookRemoval serves the duplicates panel inside the shared /api/books subrouter: books with the
// same bytes, and removing the ones the administrator picks.
func (c *removalHTTP) mountBookRemoval(r chi.Router) {
	jsonRoute(r, http.MethodGet, "/duplicates", http.StatusOK, seriesEditRefusals, c.getDuplicateBooks)
	jsonBodyRoute(r, http.MethodPost, "/remove", http.StatusOK, seriesEditRefusals, c.removeBooks)
}

// DuplicateGroups are the books whose files have the same hash, one group per hash.
type DuplicateGroups struct {
	Groups []DuplicateGroup `json:"groups"`
}

// DuplicateGroup is the books sharing one file hash, by ID.
type DuplicateGroup struct {
	FileHash string          `json:"file_hash"`
	Books    []DuplicateBook `json:"books"`
}

// DuplicateBook is one copy as the administrator weighs which to keep: where it is on the server, how
// big it is and which series holds it.
type DuplicateBook struct {
	ID         int64  `json:"id"`
	Name       string `json:"name"`
	Path       string `json:"path"`
	Size       int64  `json:"size"`
	PageCount  int64  `json:"page_count"`
	FileHash   string `json:"file_hash"`
	SeriesID   int64  `json:"series_id"`
	SeriesName string `json:"series_name"`
}

// BookRemovalRequest names the books to remove; move_to_trash moves their files into the trash
// directory beside the database first.
type BookRemovalRequest struct {
	BookIDs     []int64 `json:"book_ids"`
	MoveToTrash bool    `json:"move_to_trash"`
}

// BookRemoval counts what a removal did: records removed, files moved to the trash, and books it could
// not remove (gone already, or a file that would not move).
type BookRemoval struct {
	Removed int `json:"removed"`
	Trashed int `json:"trashed"`
	Failed  int `json:"failed"`
}

// getDuplicateBooks 返回按 file_hash 分组的重复书籍。
func (c *removalHTTP) getDuplicateBooks(r *http.Request) (DuplicateGroups, error) {
	rows, err := c.store.FindDuplicateBooks(r.Context())
	if err != nil {
		return DuplicateGroups{}, err
	}
	groupIndex := make(map[string]int)
	groups := make([]DuplicateGroup, 0)
	for _, row := range rows {
		idx, ok := groupIndex[row.FileHash]
		if !ok {
			idx = len(groups)
			groupIndex[row.FileHash] = idx
			groups = append(groups, DuplicateGroup{FileHash: row.FileHash})
		}
		groups[idx].Books = append(groups[idx].Books, DuplicateBook{
			ID: row.ID, Name: row.Name, Path: row.Path, Size: row.Size, PageCount: row.PageCount,
			FileHash: row.FileHash, SeriesID: row.SeriesID, SeriesName: row.SeriesName,
		})
	}
	return DuplicateGroups{Groups: groups}, nil
}

// removeBooks 从库中移除选中书籍（删除数据库记录）。move_to_trash 为真时先把原文件移入回收站目录。
func (c *removalHTTP) removeBooks(r *http.Request, req BookRemovalRequest) (BookRemoval, error) {
	ctx := r.Context()
	if len(req.BookIDs) == 0 {
		return BookRemoval{}, nil
	}

	// Acquire all affected libraries before changing any book, then reload paths below.
	held := map[int64]bool{}
	for _, id := range req.BookIDs {
		book, err := c.store.GetBook(ctx, id)
		if err != nil || held[book.LibraryID] {
			continue
		}
		release, err := c.engine.AcquireLibraryRead(book.LibraryID)
		if err != nil {
			return BookRemoval{}, err
		}
		defer release()
		held[book.LibraryID] = true
	}

	var trashDir string
	if req.MoveToTrash {
		trashDir = filepath.Join(filepath.Dir(c.databasePath()), "trash")
		if err := os.MkdirAll(trashDir, 0o755); err != nil {
			return BookRemoval{}, fmt.Errorf("prepare trash directory: %w", err)
		}
	}

	var outcome BookRemoval
	// 记录受影响的系列：删除会改变系列组成，而 series.book_count/total_pages 与每用户的
	// user_series_progress 都是派生数据，不重算就会长期偏差（进度条与「已完成」计数出错）。
	// 按系列去重后统一刷新，避免同系列被重复触发 N 次全量重算。
	affectedSeries := make(map[int64]struct{})
	for _, id := range req.BookIDs {
		book, err := c.store.GetBook(ctx, id)
		if err != nil {
			outcome.Failed++
			continue
		}
		if req.MoveToTrash && trashDir != "" {
			if err := moveFileToTrash(book.Path, trashDir, id); err != nil {
				// 移动失败即不删记录，避免留下孤儿文件与不一致状态。
				slog.WarnContext(ctx, "move book file to trash failed", "book_id", id, "path", book.Path, "error", err)
				outcome.Failed++
				continue
			}
			outcome.Trashed++
		}
		if err := c.store.DeleteBook(ctx, id); err != nil {
			slog.ErrorContext(ctx, "delete book record failed", "book_id", id, "error", err)
			outcome.Failed++
			continue
		}
		affectedSeries[book.SeriesID] = struct{}{}
		outcome.Removed++
	}

	for seriesID := range affectedSeries {
		if err := c.store.RefreshSeriesDerivedData(ctx, seriesID); err != nil {
			slog.WarnContext(ctx, "refresh series derived data after removal failed", "series_id", seriesID, "error", err)
		}
	}

	c.invalidateDashboardStatsCache("dedup_remove")
	return outcome, nil
}

// moveFileToTrash 把文件移入回收站目录（文件名前缀 book ID 避免碰撞）；跨盘 rename 失败时回退复制+删除。
func moveFileToTrash(srcPath, trashDir string, bookID int64) error {
	dest := filepath.Join(trashDir, strconv.FormatInt(bookID, 10)+"-"+filepath.Base(srcPath))
	// Reserve a new name before rename or copy. A prior trash entry can outlive its book ID.
	reservation, err := os.OpenFile(dest, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	if err := reservation.Close(); err != nil {
		_ = os.Remove(dest)
		return err
	}
	if err := os.Rename(srcPath, dest); err == nil {
		return nil
	}
	// 跨设备等 rename 失败：复制后删除源。
	if err := os.Remove(dest); err != nil {
		return err
	}
	in, err := os.Open(srcPath)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(dest, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		_ = os.Remove(dest)
		return err
	}
	if err := out.Close(); err != nil {
		_ = os.Remove(dest)
		return err
	}
	in.Close()
	if err := os.Remove(srcPath); err != nil {
		// 删源失败（只读挂载、权限、被占用）时必须回滚副本：否则回收站里留下一份拷贝、
		// 原位置文件还在，用户看到的是「删除失败」但磁盘上凭空多了一份，且调用方因为
		// 收到错误不会删记录，下次重试又会再复制一次。
		_ = os.Remove(dest)
		return err
	}
	return nil
}
