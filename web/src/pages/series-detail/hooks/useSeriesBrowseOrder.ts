import { useDevicePreferences } from '../../../session/devicePreferences';
import { seriesOrderKey } from '../../../utils/browserPreferences';
import { useCallback, useState } from 'react';
import type { BookView } from '../../../api/generated';
import type { SeriesVolume } from '../../../features/series-workspace/volumes';

export type BrowseOrderField = 'series_order' | 'name' | 'modified_at';
export type BrowseOrderDir = 'asc' | 'desc';

export interface BrowseOrder {
  field: BrowseOrderField;
  dir: BrowseOrderDir;
}

export const DEFAULT_BROWSE_ORDER: BrowseOrder = {
  field: 'series_order',
  dir: 'asc',
};

function parseTimestamp(value: string): number | null {
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

/** 按当前浏览排序重排一组书；不修改输入数组，并列回退服务端原始顺序。 */
export function sortBooksByBrowseOrder(
  books: readonly BookView[],
  order: BrowseOrder,
  locale: string,
): BookView[] {
  if (order.field === 'series_order') {
    return order.dir === 'asc' ? [...books] : [...books].reverse();
  }

  const indexed = books.map((book, index) => ({ book, index }));
  const direction = order.dir === 'asc' ? 1 : -1;

  if (order.field === 'name') {
    const collator = new Intl.Collator(locale || undefined, {
      numeric: true,
      sensitivity: 'base',
    });
    indexed.sort((a, b) => {
      const labelA = a.book.title || a.book.name;
      const labelB = b.book.title || b.book.name;
      const cmp = collator.compare(labelA, labelB);
      return cmp !== 0 ? cmp * direction : a.index - b.index;
    });
    return indexed.map((entry) => entry.book);
  }

  indexed.sort((a, b) => {
    const timeA = parseTimestamp(a.book.file_modified_at);
    const timeB = parseTimestamp(b.book.file_modified_at);
    if (timeA === timeB) return a.index - b.index;
    if (timeA === null) return 1;
    if (timeB === null) return -1;
    return (timeA - timeB) * direction;
  });
  return indexed.map((entry) => entry.book);
}

/**
 * 按当前浏览排序派生多卷展示列表：每卷内部按当前维度与方向重排，倒序时同步反转分卷顺序。
 */
export function sortVolumesByBrowseOrder(
  volumes: readonly SeriesVolume[],
  order: BrowseOrder,
  locale: string,
): SeriesVolume[] {
  const mapped = volumes.map((volume) => ({
    ...volume,
    books: sortBooksByBrowseOrder(volume.books, order, locale),
  }));
  return order.dir === 'desc' ? mapped.reverse() : mapped;
}


function isBrowseOrderField(value: unknown): value is BrowseOrderField {
  return value === 'series_order' || value === 'name' || value === 'modified_at';
}

function isBrowseOrderDir(value: unknown): value is BrowseOrderDir {
  return value === 'asc' || value === 'desc';
}

function loadStoredBrowseOrder(seriesId: string | undefined, read: (key: string) => string | null): BrowseOrder {
  if (!seriesId || typeof window === 'undefined') return DEFAULT_BROWSE_ORDER;
  try {
    const raw = read(seriesOrderKey(seriesId));
    if (!raw) return DEFAULT_BROWSE_ORDER;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return DEFAULT_BROWSE_ORDER;
    const { field, dir } = parsed as { field?: unknown; dir?: unknown };
    return {
      field: isBrowseOrderField(field) ? field : DEFAULT_BROWSE_ORDER.field,
      dir: isBrowseOrderDir(dir) ? dir : DEFAULT_BROWSE_ORDER.dir,
    };
  } catch {
    return DEFAULT_BROWSE_ORDER;
  }
}

/**
 * 系列详情页本地浏览排序状态；按系列持久化在浏览器 localStorage，仅影响当前页面展示，
 * 不写入 URL 也不改变服务端系列书序。
 */
export function useSeriesBrowseOrder(seriesId: string | undefined) {
  const { readPreference, writePreference } = useDevicePreferences();
  const [order, setOrder] = useState<BrowseOrder>(() => loadStoredBrowseOrder(seriesId, readPreference));

  const update = useCallback(
    (updater: (prev: BrowseOrder) => BrowseOrder) => {
      setOrder((prev) => {
        const next = updater(prev);
        if (seriesId) writePreference(seriesOrderKey(seriesId), JSON.stringify(next));
        return next;
      });
    },
    [seriesId, writePreference],
  );

  const setField = useCallback(
    (field: BrowseOrderField) => {
      update((prev) => ({ ...prev, field }));
    },
    [update],
  );

  const toggleDir = useCallback(() => {
    update((prev) => ({ ...prev, dir: prev.dir === 'asc' ? 'desc' : 'asc' }));
  }, [update]);

  return { order, setField, toggleDir };
}
