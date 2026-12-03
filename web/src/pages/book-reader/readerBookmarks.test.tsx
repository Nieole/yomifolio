// @vitest-environment jsdom
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { fetchStub, jsonResponse } from '../../test/fetchStub';
import { readingBookmark } from '../../test/fixtures';
import { BookmarkPanel } from './BookmarkPanel';
import { useReaderBookmarks } from './useReaderBookmarks';

afterEach(() => { cleanup(); vi.resetAllMocks(); });

const BOOKMARKS = '/api/books/1/bookmarks';
const SAVED_BOOKMARK = '/api/books/1/bookmarks/41';

const saved = readingBookmark(41, 5, { note: 'saved note' });
const t = (key: string) => key;
// 等保存应答落进书签列表时要排除输入框：受控 textarea 会把当前值同步成自己的文本，不排除它，findByText
// 在请求还没应答时就找到输入框自己，随后对列表的同步断言就和应答的那次重渲染赛跑。
const LIST_TEXT_ONLY = { ignore: 'script, style, textarea' };

function ReaderBookmarks({ bookId = '1' }: { bookId?: string }) {
  const state = useReaderBookmarks({ bookId, pageCount: 12, currentPageNumber: 5 });
  return <BookmarkPanel t={t} {...state} loading={false} currentPageNumber={5}
    onBookmarkNoteChange={state.setBookmarkNote} onSaveBookmark={state.saveBookmark}
    onDeleteBookmark={state.deleteBookmark} onJumpToPage={() => {}} />;
}

it('loads notes, updates the existing bookmark and deletes it through the reader panel', async () => {
  const stub = fetchStub()
    .on('GET', BOOKMARKS, [saved])
    .on('POST', BOOKMARKS, jsonResponse({ ...saved, note: 'edited note' }, { status: 201 }))
    .on('DELETE', SAVED_BOOKMARK, { bookmark_id: 41 });
  render(<ReaderBookmarks />);
  await screen.findByText('saved note');
  // 等笔记填进输入框按显示值找：按角色找在刚起的 worker 里头一回就很贵，机器一忙，单次落空的检查就能
  // 耗光 waitFor 的期限。输入框的角色由随后改写笔记时的 getByRole 同步再认。
  await screen.findByDisplayValue('saved note');
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'edited note' } });
  fireEvent.click(screen.getByRole('button', { name: 'reader.bookmark.update' }));
  await screen.findByText('edited note', LIST_TEXT_ONLY);
  expect(screen.queryByText('saved note')).toBeNull();
  expect(screen.getAllByTitle('reader.bookmark.delete')).toHaveLength(1);
  expect(stub.requests('POST', BOOKMARKS).map((req) => req.body)).toEqual([{ page: 5, note: 'edited note' }]);
  fireEvent.click(screen.getByTitle('reader.bookmark.delete'));
  await screen.findByText('reader.bookmark.empty');
  expect(stub.requests('DELETE', SAVED_BOOKMARK)).toHaveLength(1);
});

it('shows an empty list and creates a bookmark with the returned identity', async () => {
  const stub = fetchStub()
    .on('GET', BOOKMARKS, [])
    .on('POST', BOOKMARKS, jsonResponse(saved, { status: 201 }))
    .on('DELETE', SAVED_BOOKMARK, { bookmark_id: 41 });
  render(<ReaderBookmarks />);
  await screen.findByText('reader.bookmark.empty');
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'saved note' } });
  fireEvent.click(screen.getByRole('button', { name: 'reader.bookmark.addCurrent' }));
  await screen.findByText('saved note', LIST_TEXT_ONLY);
  fireEvent.click(screen.getByTitle('reader.bookmark.delete'));
  await waitFor(() => expect(stub.requests('DELETE', SAVED_BOOKMARK)).toHaveLength(1));
});

it('aborts the bookmark read when the reader leaves the book', async () => {
  const stub = fetchStub().on('GET', BOOKMARKS, () => new Promise(() => {}));
  const reader = renderHook(() => useReaderBookmarks({ bookId: '1', pageCount: 12, currentPageNumber: 5 }));
  await waitFor(() => expect(stub.requests('GET', BOOKMARKS)).toHaveLength(1));

  reader.unmount();

  expect(stub.requests('GET', BOOKMARKS)[0].signal?.aborted).toBe(true);
});
