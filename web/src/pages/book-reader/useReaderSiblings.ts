import { useEffect, useMemo, useRef, useState } from 'react';
import { HttpError, localeHeaders, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../../api/http';
import type { BookView } from '../../api/generated';
import { useSeriesContext } from '../../features/series-context/useSeriesContext';
import { volumeOfBook } from '../../features/series-context/volumes';
import type { ReaderBookInfo } from './types';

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

function toSibling(info: ReaderBookInfo | null): SiblingBook | null {
  if (!info || !info.id) return null;
  const title = info.title?.Valid && info.title.String ? info.title.String : info.name;
  return {
    id: info.id,
    name: info.name,
    title,
    volume: info.volume || '',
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

  useEffect(() => {
    if (!bookId || loading) return undefined;
    let cancelled = false;
     
    setPrev(null);
    setNext(null);

    fetch(`/api/book-prev/${bookId}`, { headers: localeHeaders(), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
      .then(async (res) => {
        await throwIfNotOk(res);
        const info = (await res.json()) as ReaderBookInfo;
        if (!cancelled) setPrev(toSibling(info));
      })
      .catch((err) => {
        if (cancelled) return;
        if (!(err instanceof HttpError) || err.status !== 404) {
          console.error('Failed to load previous book', err);
        }
        setPrev(null);
      });

    fetch(`/api/book-next/${bookId}`, { headers: localeHeaders(), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
      .then(async (res) => {
        await throwIfNotOk(res);
        const info = (await res.json()) as ReaderBookInfo;
        if (!cancelled) setNext(toSibling(info));
      })
      .catch((err) => {
        if (cancelled) return;
        if (!(err instanceof HttpError) || err.status !== 404) {
          console.error('Failed to load next book', err);
        }
        setNext(null);
      });

    return () => { cancelled = true; };
  }, [bookId, loading]);

  // 系列 ID 由书籍数据那一侧在书信息落地时命令式写下，紧接着结束加载、重新渲染，这里在渲染时读它。
  // 换到别的系列时上下文当场清空：两个系列都有「第 1 卷」时（极常见），留着旧系列的书就会让
  // 卷内章节列表在新上下文回来之前列着另一个系列的书。
  const seriesId = seriesIdRef.current ? String(seriesIdRef.current) : undefined;
  const { volumes, error, retry } = useSeriesContext({ seriesId });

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
