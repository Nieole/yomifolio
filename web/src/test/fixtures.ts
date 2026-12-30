/**
 * 按生成的契约类型定型的共享测试夹具：每个构造器给出一份字段齐全的视图，测试只写它关心的字段。
 * 新的视图夹具加在这里，不在各测试文件里手写一份。
 */

import type {
  AIGroupingCollectionView,
  AIGroupingReviewPage,
  AIGroupingReviewView,
  BookView,
  CollectionSeriesItem,
  CollectionSummary,
  CollectionView,
  ContinueReadingItem,
  DashboardStats,
  DuplicateBook,
  DuplicateGroup,
  FranchiseRelation,
  FranchiseState,
  KOReaderAccountResponse,
  KOReaderDeviceDiagnosticsResponse,
  KOReaderSystemResponse,
  MetadataReviewApplication,
  MetadataReviewBatchResult,
  MetadataReviewInboxItem,
  MetadataReviewInboxPage,
  MetadataReviewOutcome,
  ReadingBookmark,
  ReadingListItemView,
  ReadingListSummary,
  ReadMarkResult,
  ReviewInboxSummary,
  RunSnapshot,
  ScrapeCandidates,
  ScrapeOutcome,
  ScrapeResult,
  SearchHit,
  SearchHitFields,
  SearchResult,
  SeriesContextResponse,
  SeriesListItem,
  SeriesMetadata,
  SeriesPage,
  SeriesRelation,
  SeriesSelectionEdit,
  SeriesView,
  SeriesVolumeSummary,
  SmartCollectionSeriesResponse,
  SmartCollectionSnapshotPreview,
  SmartFilter,
} from '../api/generated';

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
    file_modified_at: '2026-01-01T00:00:00Z',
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
    book_sort_mode: 'auto',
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

/** readMarkResult 是一次标记阅读状态写进了 committed 这几本书、没有活动记录失败的答复。 */
export function readMarkResult(committed: number[] = [], fields: Partial<ReadMarkResult> = {}): ReadMarkResult {
  return { updated: committed.length, committed_book_ids: committed, warnings: 0, ...fields };
}

/** dashboardStats 是一个空书库、这位读者什么都没读过的概览。 */
export function dashboardStats(fields: Partial<DashboardStats> = {}): DashboardStats {
  return { total_series: 0, total_books: 0, read_books: 0, total_pages: 0, active_days_7: 0, library_sizes: [], ...fields };
}

/** continueReading 是「继续阅读」里系列 1 的书 bookId：10 页、没有标题、还没读过一页。 */
export function continueReading(bookId: number, fields: Partial<ContinueReadingItem> = {}): ContinueReadingItem {
  return {
    series_id: 1,
    series_name: '系列1',
    book_id: bookId,
    book_name: `书${bookId}`,
    book_title: null,
    cover_path: '',
    last_read_page: null,
    last_read_at: null,
    page_count: 10,
    ...fields,
  };
}

/** sequelSuggestion 是「继续阅读」里接在读完的系列 1 之后的续作系列 seriesId，没有书。 */
export function sequelSuggestion(seriesId: number, fields: Partial<ContinueReadingItem> = {}): ContinueReadingItem {
  return continueReading(0, { series_id: seriesId, series_name: `系列${seriesId}`, book_name: '', page_count: 0, is_sequel_suggestion: true, relation_type: 'sequel', source_series_name: '系列1', ...fields });
}

/** readingBookmark 是书 1 第 page 页上没有笔记的书签。 */
export function readingBookmark(id: number, page: number, fields: Partial<ReadingBookmark> = {}): ReadingBookmark {
  return { id, book_id: 1, page, note: '', created_at: '2026-10-20T00:00:00Z', updated_at: '2026-10-20T00:00:00Z', ...fields };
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
    failed_task_summary: { count: 0, latest_at: null },
    continue: {
      next_unread_book_id: null, last_read_book_id: null, last_read_page: null, last_read_at: null,
      total_books: books.length, read_books: 0, total_pages: 0, read_pages: 0,
    },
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

/** readingList 是一份没有说明、装着一个系列的阅读清单。 */
export function readingList(id: number, fields: Partial<ReadingListSummary> = {}): ReadingListSummary {
  return {
    id,
    name: `清单${id}`,
    description: '',
    sort_order: id * 10,
    item_count: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...fields,
  };
}

/** readingListItem 是清单 1 里的系列 seriesId：一本书、没读过、没有封面，接着读不了。 */
export function readingListItem(id: number, seriesId: number, fields: Partial<ReadingListItemView> = {}): ReadingListItemView {
  return {
    id,
    reading_list_id: 1,
    series_id: seriesId,
    sort_order: id * 10,
    note: '',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    series_name: `系列${seriesId}`,
    series_title: '',
    book_count: 1,
    cover_path: '',
    next_book_id: 0,
    read_books: 0,
    completed_books: 0,
    total_books: 1,
    ...fields,
  };
}

/** smartFilter 是资料库 1 里一个没有任何筛选条件、按名称正序、每页 30 条的智能书架。 */
export function smartFilter(id: number, fields: Partial<SmartFilter> = {}): SmartFilter {
  return {
    id,
    library_id: 1,
    name: `书架${id}`,
    activeTag: null,
    activeAuthor: null,
    activeStatus: null,
    activeLetter: null,
    readState: null,
    minRating: null,
    maxRating: null,
    minProgress: null,
    maxProgress: null,
    addedWithinDays: null,
    sortByField: 'name',
    sortDir: 'asc',
    pageSize: 30,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...fields,
  };
}

/** collectionView 是合集页左栏里一个空的手工合集 id。 */
export function collectionView(id: number, fields: Partial<CollectionView> = {}): CollectionView {
  return {
    view_id: `collection:${id}`,
    numeric_id: id,
    kind: 'collection',
    name: `合集${id}`,
    description: '',
    series_count: 0,
    source_type: 'manual',
    sort_order: 0,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...fields,
  };
}

/** smartCollectionView 是合集页左栏里资料库 1 的智能书架 filter，成员数为 0。 */
export function smartCollectionView(filter: SmartFilter, fields: Partial<CollectionView> = {}): CollectionView {
  return collectionView(filter.id, {
    view_id: `smart:${filter.id}`,
    kind: 'smart',
    name: filter.name,
    library_id: filter.library_id,
    source_type: 'smart_filter',
    smart_filter: filter,
    ...fields,
  });
}

/** collectionSummary 是「加入合集」里一个空的手工合集 id。 */
export function collectionSummary(id: number, fields: Partial<CollectionSummary> = {}): CollectionSummary {
  return {
    id,
    name: `合集${id}`,
    description: '',
    cover_url: '',
    sort_order: 0,
    series_count: 0,
    source_type: 'manual',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...fields,
  };
}

/** collectionSeriesItem 是手工合集里一本书、没有封面的系列 seriesId。 */
export function collectionSeriesItem(seriesId: number, fields: Partial<CollectionSeriesItem> = {}): CollectionSeriesItem {
  return { series_id: seriesId, series_name: `系列${seriesId}`, cover_path: null, book_count: 1, added_at: '2026-01-01T00:00:00Z', ...fields };
}

/** smartCollectionPage 是智能书架 filter 从第一项起的一页成员 items，总数就是 items 的条数。 */
export function smartCollectionPage(filter: SmartFilter, items: SeriesListItem[], fields: Partial<SmartCollectionSeriesResponse> = {}): SmartCollectionSeriesResponse {
  return {
    items,
    total: items.length,
    limit: filter.pageSize,
    offset: 0,
    filter,
    kind: 'smart',
    view_id: `smart:${filter.id}`,
    view_name: filter.name,
    ...fields,
  };
}

/** snapshotPreview 是把智能书架 filter 的成员 items 全数固化、名字不撞的预览。 */
export function snapshotPreview(filter: SmartFilter, items: SeriesListItem[], fields: Partial<SmartCollectionSnapshotPreview> = {}): SmartCollectionSnapshotPreview {
  return {
    filter_id: filter.id,
    name: filter.name,
    description: '',
    items,
    total: items.length,
    preview_limit: 12,
    snapshot_limit: 1000,
    snapshot_count: items.length,
    truncated: false,
    name_conflict: false,
    filter,
    ...fields,
  };
}

/** seriesRelation 是从当前系列看过去、指向 targetSeriesId 的一条续作关联。 */
export function seriesRelation(id: number, targetSeriesId: number, fields: Partial<SeriesRelation> = {}): SeriesRelation {
  return { id, target_series_id: targetSeriesId, target_series_name: `系列${targetSeriesId}`, relation_type: 'sequel', ...fields };
}

/** franchiseRelation 是作品群图里 source → target 的一条续作边，两端都没有封面。 */
export function franchiseRelation(id: number, sourceSeriesId: number, targetSeriesId: number, fields: Partial<FranchiseRelation> = {}): FranchiseRelation {
  return {
    id,
    source_series_id: sourceSeriesId,
    target_series_id: targetSeriesId,
    relation_type: 'sequel',
    source_series_name: `系列${sourceSeriesId}`,
    target_series_name: `系列${targetSeriesId}`,
    source_cover_path: '',
    target_cover_path: '',
    ...fields,
  };
}

/** franchiseState 是一份与关联同步、已经建好过的作品群投影。 */
export function franchiseState(fields: Partial<FranchiseState> = {}): FranchiseState {
  return { desired_version: 1, applied_version: 1, available: true, stale: false, status: 'current', ...fields };
}

/** koreaderSystem 是同步关闭、没有账号、从未同步过的 KOReader 设置。 */
export function koreaderSystem(fields: Partial<KOReaderSystemResponse> = {}): KOReaderSystemResponse {
  return {
    enabled: false,
    base_path: '/koreader',
    allow_registration: false,
    match_mode: 'binary_hash',
    path_ignore_extension: false,
    path_match_depth: 2,
    account_count: 0,
    enabled_account_count: 0,
    latest_error: null,
    stats: {
      configured: false,
      has_password: false,
      has_valid_sync_key: false,
      username: '',
      account_count: 0,
      enabled_account_count: 0,
      total_books: 0,
      hashed_books: 0,
      unmatched_progress_count: 0,
      matched_progress_count: 0,
      latest_sync_at: null,
    },
    ...fields,
  };
}

/** koreaderAccount 是一个启用中、从未用过的设备账号。 */
export function koreaderAccount(id: number, fields: Partial<KOReaderAccountResponse> = {}): KOReaderAccountResponse {
  return {
    id,
    username: `reader${id}`,
    sync_key: `key${id}`,
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    last_used_at: null,
    latest_error: null,
    ...fields,
  };
}

/** koreaderDiagnostics 是还没有设备同步过的诊断。 */
export function koreaderDiagnostics(fields: Partial<KOReaderDeviceDiagnosticsResponse> = {}): KOReaderDeviceDiagnosticsResponse {
  return {
    summary: { device_count: 0, healthy_devices: 0, attention_devices: 0, total_records: 0, matched_records: 0, unmatched_records: 0, conflict_count: 0, error_conflict_count: 0 },
    devices: [],
    conflicts: [],
    ...fields,
  };
}

/** seriesMetadata 是来源里标题为 title、条目编号为 sourceId、别的什么都没给的一条条目。 */
export function seriesMetadata(title: string, sourceId: number, fields: Partial<SeriesMetadata> = {}): SeriesMetadata {
  return {
    Title: title,
    OriginalTitle: '',
    Summary: '',
    Publisher: '',
    Status: '',
    CoverURL: '',
    Rating: 0,
    Tags: [],
    Authors: [],
    SourceID: sourceId,
    SourceURL: '',
    Provider: '',
    Confidence: 0,
    ReleaseDate: '',
    VolumeCount: 0,
    ...fields,
  };
}

/** scrapeCandidates 是来源按默认分页答回的 results，总数就是条数，所以没有下一页。 */
export function scrapeCandidates(results: SeriesMetadata[], fields: Partial<ScrapeCandidates> = {}): ScrapeCandidates {
  return { results, provider: 'bangumi', limit: 20, offset: 0, total: results.length, next_offset: null, ...fields };
}

/** scrapeResult 是一次刮削的结局；只有 queued 带着审核与字段数（默认 3 个字段）。 */
export function scrapeResult(outcome: ScrapeOutcome, fields: Partial<ScrapeResult> = {}): ScrapeResult {
  return outcome === 'queued'
    ? { outcome, review_id: 1, field_count: 3, ...fields }
    : { outcome, review_id: null, field_count: 0, ...fields };
}

/** duplicateBook 是系列 1 里一本 1 KiB、10 页、哈希为 hash 的书。 */
export function duplicateBook(id: number, hash: string, fields: Partial<DuplicateBook> = {}): DuplicateBook {
  return { id, name: `书${id}.cbz`, path: `/library/书${id}.cbz`, size: 1024, page_count: 10, file_hash: hash, series_id: 1, series_name: '系列1', ...fields };
}

/** duplicateGroup 是哈希为 hash 的 books 这一组重复书。 */
export function duplicateGroup(hash: string, books: DuplicateBook[]): DuplicateGroup {
  return { file_hash: hash, books };
}

/** aiGroupingCollection 是审核 reviewId 里一条待裁决的候选合集，只提了系列 1。 */
export function aiGroupingCollection(id: number, reviewId: number, fields: Partial<AIGroupingCollectionView> = {}): AIGroupingCollectionView {
  return {
    id,
    review_id: reviewId,
    name: `候选合集 ${id}`,
    description: '',
    series_ids: [1],
    series: [{ id: 1, name: '系列一', title: '' }],
    series_count: 1,
    status: 'pending',
    created_collection_id: null,
    ...fields,
  };
}

/** aiGroupingReview 是资料库 1（主库）里一条待裁决的 AI 分组审核，带一条候选合集。 */
export function aiGroupingReview(id: number, fields: Partial<AIGroupingReviewView> = {}): AIGroupingReviewView {
  return {
    id,
    library_id: 1,
    library_name: '主库',
    provider: 'ollama',
    status: 'pending',
    summary: '',
    candidate_count: 1,
    collection_count: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    applied_at: null,
    rejected_at: null,
    collections: [aiGroupingCollection(id * 100, id)],
    ...fields,
  };
}

/** aiGroupingReviewPage 是从第一条起、一页 20 条的审核列表，总数就是 items 的条数。 */
export function aiGroupingReviewPage(items: AIGroupingReviewView[], fields: Partial<AIGroupingReviewPage> = {}): AIGroupingReviewPage {
  return { items, total: items.length, limit: 20, offset: 0, ...fields };
}

/** metadataReviewInboxItem 是系列 id 上一条待裁决、只提了标题、没有锁定字段的元数据提案。 */
export function metadataReviewInboxItem(id: number, fields: Partial<MetadataReviewInboxItem> = {}): MetadataReviewInboxItem {
  return {
    id,
    series_id: id,
    provider: 'bangumi',
    source_url: '',
    source_id: id,
    source_query: '',
    summary: '',
    confidence: 0.8,
    status: 'pending',
    raw_payload: '',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    applied_at: null,
    rejected_at: null,
    fields: [{ name: 'title', label: 'Title', current: '', proposed: `提案标题 ${id}`, confidence: 0.8, locked: false, source: 'bangumi', source_url: '' }],
    library_id: 1,
    library_name: '主库',
    series_name: `系列${id}`,
    series_title: '',
    cover_book_id: 0,
    field_count: 1,
    locked_field_count: 0,
    ...fields,
  };
}

/** metadataReviewInboxPage 是从第一条起、一页 30 条的提案收件箱，总数就是 items 的条数。 */
export function metadataReviewInboxPage(items: MetadataReviewInboxItem[], fields: Partial<MetadataReviewInboxPage> = {}): MetadataReviewInboxPage {
  return { items, total: items.length, limit: 30, offset: 0, ...fields };
}

/** metadataReviewApplication 是应用提案 reviewId 的结果：写了的字段写进了标题，没有剩下的。 */
export function metadataReviewApplication(reviewId: number, outcome: MetadataReviewOutcome = 'applied', fields: Partial<MetadataReviewApplication> = {}): MetadataReviewApplication {
  const wrote = outcome === 'applied' || outcome === 'partial';
  return { review_id: reviewId, outcome, applied_fields: wrote ? ['title'] : [], remaining_fields: outcome === 'partial' ? ['summary'] : [], ...fields };
}

/** metadataReviewBatch 是一次批量裁决的结果，没写的桶为空；total 是各桶条数之和。 */
export function metadataReviewBatch(fields: Partial<MetadataReviewBatchResult> = {}): MetadataReviewBatchResult {
  const buckets = { applied: [], partial: [], rejected: [], skipped: [], conflict: [], failed: [], ...fields };
  const total = buckets.applied.length + buckets.partial.length + buckets.rejected.length + buckets.skipped.length + buckets.conflict.length + buckets.failed.length;
  return { mode: 'all', total, ...buckets };
}

/** reviewInboxSummary 是各审核队列的待办数，total 只加元数据提案与 AI 分组两类。 */
export function reviewInboxSummary(metadata: number, aiGrouping = 0, koreaderUnmatched = 0): ReviewInboxSummary {
  return { counts: { metadata, ai_grouping: aiGrouping, koreader_unmatched: koreaderUnmatched, total: metadata + aiGrouping } };
}

/** seriesSelectionEdit 是一次提交了的批量编辑：committed 里的系列都存在，统计都刷新了。 */
export function seriesSelectionEdit(committed: number[], fields: Partial<SeriesSelectionEdit> = {}): SeriesSelectionEdit {
  return { updated: committed.length, committed: true, committed_series_ids: committed, refresh_failed_series_ids: [], ...fields };
}
