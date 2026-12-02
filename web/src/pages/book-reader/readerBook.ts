import type { BookView } from '../../api/generated';

/** ReaderBook 是阅读器从书信息里读的那几项。has_cover 不在其中：升级前离线缓存的书信息没有它。 */
export type ReaderBook = Pick<BookView, 'id' | 'series_id' | 'name' | 'title' | 'volume' | 'last_read_page'>;

// 升级前的 book-info 是整行数据库记录，可空的项写成 {String|Int64, Valid}。
interface LegacyNullable {
  Valid?: boolean;
  String?: string;
  Int64?: number;
}

/**
 * BookInfoBody 是 /api/book-info 可能交回的两种形状：书视图，或升级前离线下载时原样存进缓存、
 * 由 Service Worker 原样交回的旧整行。阅读器分不出来源，所以每次都按两种形状读。
 */
export type BookInfoBody = Omit<ReaderBook, 'title' | 'last_read_page'> & {
  title: ReaderBook['title'] | LegacyNullable;
  last_read_page: ReaderBook['last_read_page'] | LegacyNullable;
};

/** readerBookOf 从书信息里读出阅读器要的那几项，旧形状的可空项读成值或 null。 */
export function readerBookOf(body: BookInfoBody): ReaderBook {
  return {
    id: body.id,
    series_id: body.series_id,
    name: body.name,
    volume: body.volume,
    title: textOf(body.title),
    last_read_page: numberOf(body.last_read_page),
  };
}

function textOf(value: string | null | LegacyNullable): string | null {
  if (value == null || typeof value === 'string') return value ?? null;
  return value.Valid ? value.String ?? null : null;
}

function numberOf(value: number | null | LegacyNullable): number | null {
  if (value == null || typeof value === 'number') return value ?? null;
  return value.Valid ? value.Int64 ?? null : null;
}
