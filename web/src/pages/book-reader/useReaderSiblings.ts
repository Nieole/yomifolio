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

function toSibling(book: BookView): SiblingBook {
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
  next: SiblingBook | null;
  /** allInVolume 是服务端含有这本书的那一卷，按服务端的书序；不按本书卷名的原值去筛。 */
  allInVolume: VolumeBookEntry[];
}

/** useReaderSiblings 是阅读会话的相邻书：上一本、下一本与同卷的书，等这本书打开之后再取。 */
export function useReaderSiblings({ bookId, seriesId, loading }: UseReaderSiblingsOptions): ReaderSiblings {
  const [prev, setPrev] = useState<SiblingBook | null>(null);
  const [next, setNext] = useState<SiblingBook | null>(null);
  const neighbours = useLatestRequest();

  useEffect(() => {
    if (loading) return;
    const load = (direction: 'prev' | 'next', label: string, land: (sibling: SiblingBook | null) => void) => {
      void neighbours.follow(async (signal) => toSibling(await sendJSON<BookView>('GET', `/api/book-${direction}/${bookId}`, { signal })), {
        onSuccess: land,
        onError: (err) => {
          if (!(err instanceof HttpError) || err.status !== 404) {
            console.error(`Failed to load ${label} book`, err);
          }
          land(null);
        },
      });
    };
    load('prev', 'previous', setPrev);
    load('next', 'next', setNext);
  }, [bookId, loading, neighbours]);

  const { volumes } = useSeriesWorkspace({ seriesId: seriesId ? String(seriesId) : undefined });
  const allInVolume = useMemo(() => volumeOfBook(volumes, Number(bookId))?.books.map(toSibling) ?? [], [volumes, bookId]);

  return { prev, next, allInVolume };
}
