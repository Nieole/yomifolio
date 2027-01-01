import { isImeComposing } from '../../../utils/keyboard';
import { isAnyModalOpen } from '../../../components/ui/openModals';
import { useCallback, useMemo, useState, useEffect } from 'react';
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
 * 卷视图只渲染一卷，全选越出这一卷的话，用户以为只标了这一卷，实际写到了整个系列。选中的卷展开成卷里
 * 的书并与单选的书去重，同一本不会写两次；选择栏的计数与「全部选中」都按这批去重后的书算。批量完成后
 * 退出选择模式，再清空选择。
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


  useEffect(() => {
    if (!isSelectionMode) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.repeat || isImeComposing(event) || isAnyModalOpen()) return;
      event.preventDefault();
      toggleSelectionMode();
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [isSelectionMode, toggleSelectionMode]);

  const toggleBook = useCallback((bookId: number) => {
    setSelectedBooks((prev) => (prev.includes(bookId) ? prev.filter((id) => id !== bookId) : [...prev, bookId]));
  }, []);

  const toggleVolume = useCallback((name: string) => {
    setSelectedVolumes((prev) => (prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]));
  }, []);

  // 批量实际会处理的书：选中的卷展开成卷里的书，与单选的书去重。计数与批量都取它，两者才对得上。
  const selectedBookIds = useMemo(() => {
    const volumeBookIds = volumes
      .filter((volume) => selectedVolumes.includes(volume.name))
      .flatMap((volume) => volume.books.map((book) => book.id));
    return Array.from(new Set([...selectedBooks, ...volumeBookIds]));
  }, [volumes, selectedBooks, selectedVolumes]);

  // runBulk 把 selectedBookIds 交给 action；什么都没选时不调用。action 完成后退出选择模式并清空选择；
  // 它抛错时选择保留。
  const runBulk = useCallback(
    async (action: (bookIds: number[]) => Promise<unknown>) => {
      if (selectedBookIds.length === 0) return;
      await action(selectedBookIds);
      setIsSelectionMode(false);
      setSelectedBooks([]);
      setSelectedVolumes([]);
    },
    [selectedBookIds],
  );

  const selectedCount = selectedBookIds.length;
  // 全部选中按书判断：范围里每本书都在 selectedBookIds 里。不拿本数比，范围外选着的书会把本数凑齐。
  const allSelected = useMemo(() => {
    const selected = new Set(selectedBookIds);
    return books.length > 0 && books.every((book) => selected.has(book.id));
  }, [books, selectedBookIds]);

  // 全部选中时清空选择，否则改为选中范围里的每本书；与按钮的「全选 / 取消全选」同按 allSelected 翻转。
  const selectAllOrNone = useCallback(() => {
    setSelectedBooks(allSelected ? [] : books.map((book) => book.id));
    setSelectedVolumes([]);
  }, [allSelected, books]);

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
