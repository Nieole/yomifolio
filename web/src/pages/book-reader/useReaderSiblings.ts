import { useEffect, useMemo, useRef, useState } from 'react';
import { HttpError, localeHeaders, throwIfNotOk } from '../../api/http';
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

export interface VolumeBookEntry {
  id: number;
  name: string;
  title: string;
  volume: string;
}

function toSibling(book: BookView): SiblingBook {
  return {
    id: book.id,
    name: book.name,
    title: book.title || book.name,
    volume: book.volume,
  };
}

function toVolumeEntry(book: BookView): VolumeBookEntry {
  return {
    id: book.id,
    name: book.name,
    title: book.title || book.name,
    volume: book.volume,
  };
}

interface UseReaderSiblingsOptions {
  bookId?: string;
  seriesIdRef: { current: number | null };
  bookVolume: string;
  loading: boolean;
}

export interface UseReaderSiblingsResult {
  prev: SiblingBook | null;
  next: SiblingBook | null;
  allInVolume: VolumeBookEntry[];
  currentVolume: string;
  currentIndexInVolume: number;
}

export function useReaderSiblings({
  bookId,
  seriesIdRef,
  bookVolume,
  loading,
}: UseReaderSiblingsOptions): UseReaderSiblingsResult {
  const [prev, setPrev] = useState<SiblingBook | null>(null);
  const [next, setNext] = useState<SiblingBook | null>(null);
  // 前后书各自落地，换书时一并作废。
  const neighbours = useLatestRequest();

  useEffect(() => {
    neighbours.invalidate();
    if (!bookId || loading) return;
    setPrev(null);
    setNext(null);

    const load = (direction: 'prev' | 'next', label: string, land: (sibling: SiblingBook | null) => void) => {
      void neighbours.follow(async (signal) => {
        const res = await fetch(`/api/book-${direction}/${bookId}`, { headers: localeHeaders(), signal });
        await throwIfNotOk(res);
        return toSibling((await res.json()) as BookView);
      }, {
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

  // 系列 ID 由书籍数据那一侧在书信息落地时命令式写下，紧接着结束加载、重新渲染，这里在渲染时读它。
  const seriesId = seriesIdRef.current ? String(seriesIdRef.current) : undefined;
  const { volumes, error, retry } = useSeriesWorkspace({ seriesId });

  // 上下文没取到时，换书就是重取的时机：同一系列内换书不会换系列 ID，不重取的话一次网络抖动就让
  // 卷内章节列表一直空着，顶栏的章节列表按钮就此消失，且没有任何报错。
  const shownBookRef = useRef(bookId);
  useEffect(() => {
    if (shownBookRef.current === bookId) return;
    shownBookRef.current = bookId;
    if (error !== null) retry();
  }, [bookId, error, retry]);

  // 卷内列表就是服务端含有本书的那一卷，按服务端的书序；不按本书卷名的原值去筛。
  const allInVolume = useMemo(() => {
    const volume = bookId ? volumeOfBook(volumes, Number(bookId)) : undefined;
    return volume ? volume.books.map(toVolumeEntry) : [];
  }, [volumes, bookId]);

  const currentIndexInVolume = useMemo(() => {
    if (!bookId) return -1;
    const idNum = Number(bookId);
    return allInVolume.findIndex((b) => b.id === idNum);
  }, [allInVolume, bookId]);

  return {
    prev,
    next,
    allInVolume,
    currentVolume: bookVolume,
    currentIndexInVolume,
  };
}
