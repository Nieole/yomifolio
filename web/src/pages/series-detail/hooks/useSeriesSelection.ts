import { useCallback, useState } from 'react';
import type { BookView } from '../../../api/generated';
import type { SeriesVolume } from '../../../features/series-workspace/volumes';

export interface UseSeriesSelectionParams {
  /** 页面此刻渲染的书，即全选的范围。 */
  books: readonly BookView[];
  /** 页面此刻渲染的卷。 */
  volumes: readonly SeriesVolume[];
}

/**
 * useSeriesSelection 是系列页的批量选择，可以选单本，也可以选卷。全选的范围等于页面此刻渲染的书：
 * 卷视图只渲染一卷，全选越出这一卷的话，用户以为只标了这一卷，实际写到了整个系列。选中的卷在批量时
 * 展开成卷里的书并与单选的书去重，同一本不会写两次；批量完成后退出选择模式，再清空选择。
 */
export function useSeriesSelection({ books, volumes }: UseSeriesSelectionParams) {
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedBooks, setSelectedBooks] = useState<number[]>([]);
  const [selectedVolumes, setSelectedVolumes] = useState<string[]>([]);

  const toggleSelectionMode = useCallback(() => {
    setIsSelectionMode((prev) => {
      if (prev) {
        setSelectedBooks([]);
        setSelectedVolumes([]);
      }
      return !prev;
    });
  }, []);

  const toggleBook = useCallback((bookId: number) => {
    setSelectedBooks((prev) => (prev.includes(bookId) ? prev.filter((id) => id !== bookId) : [...prev, bookId]));
  }, []);

  const toggleVolume = useCallback((name: string) => {
    setSelectedVolumes((prev) => (prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]));
  }, []);

  const selectAllOrNone = useCallback(() => {
    const all = books.map((book) => book.id);
    setSelectedBooks((prev) => (prev.length >= all.length ? [] : all));
    setSelectedVolumes([]);
  }, [books]);

  // runBulk 把选中的卷展开成书、与单选的书去重后交给 action；什么都没选时不调用。action 完成后
  // 退出选择模式并清空选择；它抛错时选择保留。
  const runBulk = useCallback(
    async (action: (bookIds: number[]) => Promise<unknown>) => {
      const volumeBookIds = volumes
        .filter((volume) => selectedVolumes.includes(volume.name))
        .flatMap((volume) => volume.books.map((book) => book.id));
      const bookIds = Array.from(new Set([...selectedBooks, ...volumeBookIds]));
      if (bookIds.length === 0) return;
      await action(bookIds);
      setIsSelectionMode(false);
      setSelectedBooks([]);
      setSelectedVolumes([]);
    },
    [volumes, selectedBooks, selectedVolumes],
  );

  // 计数按选中的项算：一卷算一项。可选总数取全选会选中的那批书，两者同源，全选后按钮才翻成「取消全选」。
  const selectedCount = selectedBooks.length + selectedVolumes.length;
  const allSelected = selectedCount === books.length && books.length > 0;

  return {
    isSelectionMode,
    selectedBooks,
    selectedVolumes,
    selectedCount,
    allSelected,
    toggleSelectionMode,
    toggleBook,
    toggleVolume,
    selectAllOrNone,
    runBulk,
  };
}
