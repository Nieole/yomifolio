import { useCallback, useEffect, useMemo, useState } from 'react';
import { sendJSON } from '../../api/http';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import type { ReadingBookmark } from '../../api/generated';

interface UseReaderBookmarksOptions {
  /** bookId 是这个阅读器实例打开的书，挂载期间不变。 */
  bookId: string;
  pageCount: number;
  /** currentPageNumber 是读者正看着的那一页的页号，书签记在它上面。 */
  currentPageNumber: number;
}

export function useReaderBookmarks({ bookId, pageCount, currentPageNumber }: UseReaderBookmarksOptions) {
  // 书签列表与它的保存、删除共用一个作用域：离开这本书（卸载）之后迟到的答复一律不落进列表。
  const request = useLatestRequest();
  const [bookmarks, setBookmarks] = useState<ReadingBookmark[]>([]);
  const [bookmarkNote, setBookmarkNote] = useState('');
  const [savingBookmark, setSavingBookmark] = useState(false);

  const currentBookmark = useMemo(
    () => bookmarks.find((item) => item.page === currentPageNumber) || null,
    [bookmarks, currentPageNumber],
  );

  useEffect(() => {
    void request.run((signal) => sendJSON<ReadingBookmark[]>('GET', `/api/books/${bookId}/bookmarks`, { signal }), {
      onSuccess: setBookmarks,
      onError: (err) => {
        console.error('Failed to load reading bookmarks', err);
        setBookmarks([]);
      },
    });
  }, [bookId, request]);

  useEffect(() => {
    setBookmarkNote(currentBookmark?.note || '');
  }, [currentBookmark]);

  const saveBookmark = useCallback(() => {
    if (pageCount === 0) return;

    setSavingBookmark(true);
    void request.write((signal) => sendJSON<ReadingBookmark>('POST', `/api/books/${bookId}/bookmarks`, {
      body: { page: currentPageNumber, note: bookmarkNote },
      signal,
    }), {
      onSuccess: (saved) => {
        setBookmarks((prev) => {
          const next = prev.filter((item) => item.id !== saved.id && item.page !== saved.page);
          next.push(saved);
          return next.sort((a, b) => a.page - b.page);
        });
        setBookmarkNote('');
      },
      onError: (err) => console.error('Failed to save reading bookmark', err),
      onSettled: () => setSavingBookmark(false),
    });
  }, [bookId, bookmarkNote, currentPageNumber, pageCount, request]);

  const deleteBookmark = useCallback((bookmark: ReadingBookmark) => {
    void request.write((signal) => sendJSON('DELETE', `/api/books/${bookId}/bookmarks/${bookmark.id}`, { signal }), {
      onSuccess: () => setBookmarks((prev) => prev.filter((item) => item.id !== bookmark.id)),
      onError: (err) => console.error('Failed to delete reading bookmark', err),
    });
  }, [bookId, request]);

  return {
    bookmarks,
    bookmarkNote,
    setBookmarkNote,
    savingBookmark,
    currentBookmark,
    saveBookmark,
    deleteBookmark,
  };
}
