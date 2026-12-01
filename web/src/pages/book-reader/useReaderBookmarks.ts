import { useCallback, useEffect, useMemo, useState } from 'react';
import { csrfHeaders, localeHeaders, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../../api/http';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import type { ReadingBookmark } from './types';

interface UseReaderBookmarksOptions {
  bookId?: string;
  currentBookIdRef: {
    current: string | null;
  };
  activePageCount: number;
  currentPageNumber: number;
}

export function useReaderBookmarks({
  bookId,
  currentBookIdRef,
  activePageCount,
  currentPageNumber,
}: UseReaderBookmarksOptions) {
  // 书签列表只认当前这本书的最新一次读取。保存与删除只 follow，换书时一并作废：
  // 即便又回到同一本书，离开前发出的写也不落进列表。写请求不接 follow 的 signal。
  const read = useLatestRequest();
  const writes = useLatestRequest();
  const [bookmarks, setBookmarks] = useState<ReadingBookmark[]>([]);
  const [bookmarkNote, setBookmarkNote] = useState('');
  const [savingBookmark, setSavingBookmark] = useState(false);

  const currentBookmark = useMemo(
    () => bookmarks.find((item) => item.page === currentPageNumber) || null,
    [bookmarks, currentPageNumber],
  );

  const loadBookmarks = useCallback(() => {
    if (!bookId) {
      read.invalidate();
      return Promise.resolve(undefined);
    }

    return read.run(async (signal) => {
      const res = await fetch(`/api/books/${bookId}/bookmarks`, { headers: localeHeaders(), signal });
      await throwIfNotOk(res);
      return (await res.json()) as ReadingBookmark[] | null;
    }, {
      onSuccess: (items) => setBookmarks(items || []),
      onError: (err) => {
        console.error('Failed to load reading bookmarks', err);
        setBookmarks([]);
      },
    });
  }, [bookId, read]);

  useEffect(() => {
    writes.invalidate();
    setBookmarks([]);
    setBookmarkNote('');
    setSavingBookmark(false);
  }, [bookId, writes]);

  useEffect(() => {
    void loadBookmarks();
  }, [loadBookmarks]);

  useEffect(() => {
     
    setBookmarkNote(currentBookmark?.note || '');
  }, [currentBookmark]);

  // 离开这本书之后，它的保存与删除回调不发请求。
  const isCurrentBook = useCallback((target: string | undefined): target is string => !!target && target === currentBookIdRef.current, [currentBookIdRef]);

  const saveBookmark = useCallback(() => {
    if (!isCurrentBook(bookId) || activePageCount === 0) return;

    setSavingBookmark(true);
    void writes.follow(async () => {
      const res = await fetch(`/api/books/${bookId}/bookmarks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...localeHeaders(), ...csrfHeaders() },
        body: JSON.stringify({ page: currentPageNumber, note: bookmarkNote }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      await throwIfNotOk(res);
      return (await res.json()) as ReadingBookmark;
    }, {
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
  }, [activePageCount, bookId, bookmarkNote, isCurrentBook, currentPageNumber, writes]);

  const deleteBookmark = useCallback((bookmark: ReadingBookmark) => {
    if (!isCurrentBook(bookId)) return;

    void writes.follow(async () => {
      const res = await fetch(`/api/books/${bookId}/bookmarks/${bookmark.id}`, {
        method: 'DELETE',
        headers: { ...localeHeaders(), ...csrfHeaders() },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      await throwIfNotOk(res);
    }, {
      onSuccess: () => setBookmarks((prev) => prev.filter((item) => item.id !== bookmark.id)),
      onError: (err) => console.error('Failed to delete reading bookmark', err),
    });
  }, [bookId, isCurrentBook, writes]);

  const resetBookmarks = useCallback(() => {
    setBookmarks([]);
    setBookmarkNote('');
    setSavingBookmark(false);
  }, []);

  return {
    bookmarks,
    bookmarkNote,
    setBookmarkNote,
    savingBookmark,
    currentBookmark,
    saveBookmark,
    deleteBookmark,
    resetBookmarks,
  };
}
