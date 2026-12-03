import { useEffect, useMemo, useState } from 'react';
import { HttpError, sendJSON } from '../../api/http';
import type { BookView } from '../../api/generated';
import { useSeriesWorkspace } from '../../features/series-workspace/useSeriesWorkspace';
import { volumeOfBook } from '../../features/series-workspace/volumes';
import { useLatestRequest } from '../../hooks/useLatestRequest';

export interface SiblingBook {
  id: number;
  name: string;
  title: string;
  volume: string;
}

export type VolumeBookEntry = SiblingBook;

/** siblingOf 是一本书在阅读器导航里显示的那几项：没有标题时用文件名。 */
export function siblingOf(book: BookView): SiblingBook {
  return {
    id: book.id,
    name: book.name,
    title: book.title || book.name,
    volume: book.volume,
  };
}

interface UseReaderSiblingsOptions {
  bookId: string;
  /** seriesId 在书信息落地之前为 null：那时不知道这本书在哪个系列。 */
  seriesId: number | null;
  loading: boolean;
}

export interface ReaderSiblings {
  prev: SiblingBook | null;
  /** allInVolume 是服务端含有这本书的那一卷，按服务端的书序；不按本书卷名的原值去筛。 */
  allInVolume: VolumeBookEntry[];
}

/**
 * useReaderSiblings 是阅读会话的上一本与同卷的书，等这本书打开之后再取。下一本不在这里：会话读到末尾要续读它，
 * 还要据它预取，由会话自己取。
 */
export function useReaderSiblings({ bookId, seriesId, loading }: UseReaderSiblingsOptions): ReaderSiblings {
  const [prev, setPrev] = useState<SiblingBook | null>(null);
  const neighbours = useLatestRequest();

  useEffect(() => {
    if (loading) return;
    void neighbours.follow(async (signal) => siblingOf(await sendJSON<BookView>('GET', `/api/book-prev/${bookId}`, { signal })), {
      onSuccess: setPrev,
      onError: (err) => {
        if (!(err instanceof HttpError) || err.status !== 404) {
          console.error('Failed to load previous book', err);
        }
        setPrev(null);
      },
    });
  }, [bookId, loading, neighbours]);

  const { volumes } = useSeriesWorkspace({ seriesId: seriesId ? String(seriesId) : undefined });
  const allInVolume = useMemo(() => volumeOfBook(volumes, Number(bookId))?.books.map(siblingOf) ?? [], [volumes, bookId]);

  return { prev, allInVolume };
}
