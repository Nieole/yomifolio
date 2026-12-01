/**
 * 按生成的契约类型定型的共享测试夹具：每个构造器给出一份字段齐全的视图，测试只写它关心的字段。
 * 新的视图夹具加在这里，不在各测试文件里手写一份。
 */

import type { BookView, RunSnapshot, SearchHit, SearchHitFields, SearchResult, SeriesContextResponse, SeriesListItem, SeriesPage, SeriesView, SeriesVolumeSummary } from '../api/generated';

/** bookView 是系列 1 里一本 10 页、没读过、没有封面的书。 */
export function bookView(id: number, fields: Partial<BookView> = {}): BookView {
  return {
    id,
    series_id: 1,
    name: `书${id}`,
    title: null,
    volume: '',
    page_count: 10,
    last_read_page: null,
    is_read: false,
    has_cover: false,
    ...fields,
  };
}

/** seriesView 是资料库 1 里一个没有任何元数据的系列。 */
export function seriesView(id: number, fields: Partial<SeriesView> = {}): SeriesView {
  return {
    id,
    library_id: 1,
    name: `系列${id}`,
    title: null,
    summary: null,
    publisher: null,
    status: null,
    rating: null,
    language: null,
    locked_fields: null,
    name_initial: '',
    path: '',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    is_favorite: false,
    volume_count: 0,
    book_count: 0,
    total_pages: 0,
    ...fields,
  };
}

/** seriesListItem 是书架上的系列 id：资料库 1 里一个没有元数据、没有封面、这位读者没读过的系列。 */
export function seriesListItem(id: number, fields: Partial<SeriesListItem> = {}): SeriesListItem {
  return {
    ...seriesView(id),
    cover_path: null,
    read_pages: 0,
    last_read_at: null,
    last_read_book_id: null,
    last_read_page: null,
    ...fields,
  };
}

/** seriesPage 是装着 items 的第 1 页：没有更多，总数就是 items 的条数。 */
export function seriesPage(items: SeriesListItem[], fields: Partial<SeriesPage> = {}): SeriesPage {
  return { items, total: items.length, page: 1, limit: 30, next_cursor: '', has_more: false, ...fields };
}

/** searchHit 是全局搜索的一条命中；id 以 s_ 开头是系列，否则是书。 */
export function searchHit(id: string, title: string, fields: Partial<SearchHitFields> = {}): SearchHit {
  return { id, score: 0.5, fields: { id, title, series_name: '', type: id.startsWith('s_') ? 'series' : 'book', cover_path: '', ...fields } };
}

/** searchResult 是装着 hits 的一批搜索结果。 */
export function searchResult(hits: SearchHit[], fields: Partial<SearchResult> = {}): SearchResult {
  return { hits, total_hits: hits.length, max_score: hits.length ? 0.5 : 0, has_more: false, next_cursor: '', ...fields };
}

/** volumeSummary 是由 books 按给定顺序组成的一卷，页数与封面从这几本书算出。 */
export function volumeSummary(name: string, books: BookView[]): SeriesVolumeSummary {
  const readPages = (book: BookView) => (book.is_read ? book.page_count : Math.min(book.last_read_page ?? 0, book.page_count));
  return {
    name,
    book_count: books.length,
    total_pages: books.reduce((sum, book) => sum + book.page_count, 0),
    read_pages: books.reduce((sum, book) => sum + readPages(book), 0),
    cover_book_id: books.find((book) => book.has_cover)?.id ?? null,
    book_ids: books.map((book) => book.id),
  };
}

/** runSnapshot 是系列 1 上一次失败了的扫描运行。 */
export function runSnapshot(runId: number, fields: Partial<RunSnapshot> = {}): RunSnapshot {
  return {
    run_id: runId,
    task_id: runId,
    type: 'scan_series',
    scope: 'series',
    scope_id: 1,
    status: 'failed',
    message: '运行失败',
    current: 0,
    total: 0,
    can_cancel: false,
    can_pause: false,
    can_resume: false,
    retryable: true,
    updated_at: '2026-01-01T00:00:00Z',
    ...fields,
  };
}

type SeriesContextParts = Partial<Omit<SeriesContextResponse, 'series'>> & { series?: Partial<SeriesView> };

/**
 * seriesContext 是系列 seriesId 的上下文。books 按给定顺序就是服务端的书序；不给 volumes 时，
 * 按卷名（去掉首尾空格）把书分卷，卷与卷内的书都按它们在 books 里第一次出现的顺序。
 */
export function seriesContext(seriesId: number, { series, ...parts }: SeriesContextParts = {}): SeriesContextResponse {
  const books = parts.books ?? [];
  return {
    books,
    tags: [],
    authors: [],
    links: [],
    volumes: parts.volumes ?? volumesOf(books),
    relations: [],
    metadata_review: { reviews: [], provenance: [] },
    metadata_summary: { pending_review_count: 0, provenance_count: 0 },
    failed_tasks: [],
    failed_task_summary: { count: 0 },
    continue: { total_books: books.length, read_books: 0, total_pages: 0, read_pages: 0 },
    metadata_version: `v${seriesId}`,
    ...parts,
    series: seriesView(seriesId, { book_count: books.length, ...series }),
  };
}

function volumesOf(books: BookView[]): SeriesVolumeSummary[] {
  const byName = new Map<string, BookView[]>();
  for (const book of books) {
    const name = book.volume.trim();
    if (!name) continue;
    byName.set(name, [...(byName.get(name) ?? []), book]);
  }
  return Array.from(byName, ([name, volumeBooks]) => volumeSummary(name, volumeBooks));
}
