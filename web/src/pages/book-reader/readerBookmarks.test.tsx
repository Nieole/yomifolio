// @vitest-environment jsdom
import { useRef } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { apiClient } from '../../api/client';
import { BookmarkPanel } from './BookmarkPanel';
import { useReaderBookmarks } from './useReaderBookmarks';
import { quietPolling } from '../../test/quietPolling';

quietPolling();

vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

const saved = { id: 41, book_id: 1, page: 5, note: 'saved note', created_at: '2026-10-20', updated_at: '2026-10-20' };
const t = (key: string) => key;
// 等保存应答落进书签列表时要排除输入框：受控 textarea 会把当前值同步成自己的文本，不排除它，findByText
// 在请求还没应答时就找到输入框自己，随后对列表的同步断言就和应答的那次重渲染赛跑。
const LIST_TEXT_ONLY = { ignore: 'script, style, textarea' };

function ReaderBookmarks({ bookId = '1' }: { bookId?: string }) {
  const currentBookIdRef = useRef<string | null>(bookId);
  const state = useReaderBookmarks({ bookId, currentBookIdRef, activePageCount: 12, currentPageNumber: 5 });
  return <BookmarkPanel t={t} {...state} loading={false} currentPageNumber={5}
    onBookmarkNoteChange={state.setBookmarkNote} onSaveBookmark={state.saveBookmark}
    onDeleteBookmark={state.deleteBookmark} onJumpToPage={() => {}} />;
}

it('loads notes, updates the existing bookmark and deletes it through the reader panel', async () => {
  vi.mocked(apiClient.get).mockResolvedValue({ data: [saved] });
  vi.mocked(apiClient.post).mockResolvedValue({ data: { ...saved, note: 'edited note' } });
  vi.mocked(apiClient.delete).mockResolvedValue({ data: { status: 'Bookmark deleted' } });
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
  expect(apiClient.post).toHaveBeenCalledWith('/api/books/1/bookmarks', { page: 5, note: 'edited note' });
  fireEvent.click(screen.getByTitle('reader.bookmark.delete'));
  await screen.findByText('reader.bookmark.empty');
  expect(apiClient.delete).toHaveBeenCalledWith('/api/books/1/bookmarks/41');
});

it('shows an empty list and creates a bookmark with the returned identity', async () => {
  vi.mocked(apiClient.get).mockResolvedValue({ data: [] });
  vi.mocked(apiClient.post).mockResolvedValue({ data: saved });
  vi.mocked(apiClient.delete).mockResolvedValue({ data: {} });
  render(<ReaderBookmarks />);
  await screen.findByText('reader.bookmark.empty');
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'saved note' } });
  fireEvent.click(screen.getByRole('button', { name: 'reader.bookmark.addCurrent' }));
  await screen.findByText('saved note', LIST_TEXT_ONLY);
  fireEvent.click(screen.getByTitle('reader.bookmark.delete'));
  await waitFor(() => expect(apiClient.delete).toHaveBeenCalledWith('/api/books/1/bookmarks/41'));
});

it('ignores an old save after leaving a book and returning to the same book', async () => {
  let complete!: (value: { data: typeof saved }) => void;
  vi.mocked(apiClient.get).mockResolvedValue({ data: [] });
  vi.mocked(apiClient.post).mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
  const reader = renderHook(({ bookId }) => {
    const currentBookIdRef = useRef<string | null>(bookId);
    currentBookIdRef.current = bookId;
    return useReaderBookmarks({ bookId, currentBookIdRef, activePageCount: 12, currentPageNumber: 5 });
  }, { initialProps: { bookId: '1' } });
  await act(async () => {});
  const oldSave = reader.result.current.saveBookmark;
  const oldDelete = reader.result.current.deleteBookmark;
  act(() => oldSave());
  reader.rerender({ bookId: '2' });
  act(() => { oldSave(); oldDelete(saved); });
  expect(apiClient.post).toHaveBeenCalledTimes(1);
  expect(apiClient.delete).not.toHaveBeenCalled();
  reader.rerender({ bookId: '1' });
  await act(async () => { complete({ data: saved }); });
  expect(reader.result.current.bookmarks).toEqual([]);
});
