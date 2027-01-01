/**
 * 业务流程：系列详情把系列主体、卷册、单本、元数据审核、关系编辑和继续阅读入口组织成单系列工作区。
 * 数据边界：元数据候选要经过审核，关系变更要刷新图谱和侧栏状态。
 * 维护风险：编辑态与展示态如果不同步，会导致用户保存后仍看到旧标签、旧封面或旧关系。
 */

import { useDevicePreferences } from '../../session/devicePreferences';
import { PREFERENCE_KEYS } from '../../utils/browserPreferences';

import { PersonalFavorite } from '../../components/PersonalFavorite';
import { useCallback, useMemo, useState } from 'react';
import { useBrowseBack } from '../../session/BrowseHistoryProvider';
import { useSeriesDirectory } from './hooks/useSeriesDirectory';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { BookImage, List, Grid, FolderOpen, ArrowLeft } from 'lucide-react';
import AddToCollectionModal from '../../components/AddToCollectionModal';
import { useToast } from '../../components/ToastProvider';
import { useI18n } from '../../i18n/LocaleProvider';
import { useScrapeProviders } from '../../hooks/useScrapeProviders';
import { copyFailureKey } from '../../utils/clipboard';

import { SeriesHeroBar, SeriesDetails } from './SeriesHeroBar';
import { SeriesListAction } from './SeriesListAction';
import { getApiErrorMessage, sendJSON } from '../../api/http';
import { SeriesIdentificationBadge } from './SeriesIdentificationBadge';
import { useAuth } from '../../auth/AuthProvider';
import { SeriesQuickActions } from './SeriesQuickActions';
import { SeriesBrowseOrderControl } from './SeriesBrowseOrderControl';
import { SeriesBookOrderControl } from './SeriesBookOrderControl';
import { SeriesManualBookOrderModal, type SeriesManualBookOrderScope } from './SeriesManualBookOrderModal';
import { SeriesVolumeAccordion } from './SeriesVolumeAccordion';
import { SeriesVolumeGrid } from './SeriesVolumeGrid';
import { SeriesBookGrid } from './SeriesBookGrid';
import { SeriesSelectionBar } from './SeriesSelectionBar';
import { SeriesSidePanel, SeriesSidePanelBadge, type SeriesSidePanelTab } from './SeriesSidePanel';
import { SeriesMetadataEditorModal } from './SeriesMetadataEditorModal';
import { SeriesSearchModal } from './SeriesSearchModal';
import type { BookView } from '../../api/generated';
import { useSeriesWorkspace } from '../../features/series-workspace/useSeriesWorkspace';
import { useSeriesSelection } from './hooks/useSeriesSelection';
import { useSeriesEdit } from '../../features/series-metadata/useSeriesEdit';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { useSeriesActions } from './hooks/useSeriesActions';
import { useSeriesBookOrder } from './hooks/useSeriesBookOrder';
import { useSeriesMetadataReview } from './hooks/useSeriesMetadataReview';
import { useSeriesRelations } from './hooks/useSeriesRelations';
import { useSeriesProgress } from './hooks/useSeriesProgress';
import { useSeriesFailedTasks } from './hooks/useSeriesFailedTasks';
import { useSeriesOpenVolumes } from './hooks/useSeriesOpenVolumes';
import {
  sortBooksByBrowseOrder,
  sortVolumesByBrowseOrder,
  useSeriesBrowseOrder,
} from './hooks/useSeriesBrowseOrder';
import { buildContinueCta } from './hooks/useSeriesContinue';
import { SeriesFranchiseView } from './SeriesFranchiseView';
import { isIdentificationSource } from '../../features/identification/sources';
import { useManualSearch } from '../../features/manual-search/useManualSearch';

/**
 * 业务注释：SeriesDetailPage 是前端系列详情链路，负责卷册聚合、元数据审核、关系维护和阅读入口的页面、组件或工具入口，负责把领域状态转换为用户可操作的界面行为。
 * 调整时应同时检查加载态、空态、错误态、主题适配和调用方传入的业务语义。
 */
export default function SeriesDetailPage() {
  const { locale, t } = useI18n();
  const { seriesId } = useParams();
  const { isAdmin } = useAuth();
  const [savingFavorite, setSavingFavorite] = useState(false);
  const [params, setParams] = useSearchParams();
  const section = params.get('section');
  const current = section === 'related' || section === 'details' ? section : 'contents';

  const { showToast } = useToast();
  const scrapeProviders = useScrapeProviders();
  // 识别区的撤换走该来源的手动搜索，只有当前启用的目录来源有这个入口。
  const replaceableSources = useMemo(() => scrapeProviders.map((p) => p.id).filter(isIdentificationSource), [scrapeProviders]);

  // 系列工作区持有一个上下文投影（系列主体、书籍、标签、作者、关系、待审核元数据、失败任务和继续阅读信息）与
  // 本系列上的命令。页面与各个兄弟 hook 只消费它、只经命令写，写完一律重读，不各自请求或修补局部状态。
  const ctx = useSeriesWorkspace({ seriesId });
  const { volumes, standaloneBooks } = ctx;
  const openVolumes = useSeriesOpenVolumes({ seriesId, knownVolumes: volumes.map((v) => v.name) });
  const browseOrder = useSeriesBrowseOrder(seriesId);

  const orderedVolumes = useMemo(
    () => sortVolumesByBrowseOrder(volumes, browseOrder.order, locale),
    [volumes, browseOrder.order, locale],
  );

  const orderedStandalone = useMemo(
    () => sortBooksByBrowseOrder(standaloneBooks, browseOrder.order, locale),
    [standaloneBooks, browseOrder.order, locale],
  );

  const directory = useSeriesDirectory(orderedVolumes, orderedStandalone);
  const { term, activeVolumeName } = directory;
  const displayedVolumes = useMemo(() => term ? [] : orderedVolumes, [term, orderedVolumes]);
  const displayedStandaloneBooks = directory.books;

  const { readPreference, writePreference } = useDevicePreferences();
  const [volumeViewMode, setVolumeViewMode] = useState<'accordion' | 'grid'>(() =>
    readPreference(PREFERENCE_KEYS.volumeViewMode) === 'grid' ? 'grid' : 'accordion');
  const handleVolumeViewModeChange = useCallback((mode: 'accordion' | 'grid') => {
    setVolumeViewMode(mode);
    writePreference(PREFERENCE_KEYS.volumeViewMode, mode);
  }, [writePreference]);

  const activeVolumeBooks = directory.books;
  const renderedSelectables = useMemo(
    () =>
      activeVolumeName
        ? { books: activeVolumeBooks, volumes: [] }
        : { books: [...displayedVolumes.flatMap((v) => v.books), ...displayedStandaloneBooks], volumes: displayedVolumes },
    [activeVolumeName, activeVolumeBooks, displayedVolumes, displayedStandaloneBooks],
  );
  const selection = useSeriesSelection(renderedSelectables);

  const progress = useSeriesProgress(ctx);
  const actions = useSeriesActions(ctx);
  const bookOrder = useSeriesBookOrder(ctx);
  const [scrapeMenuOpen, setScrapeMenuOpen] = useState(false);
  // 每在手动搜索里记下一次人工识别就加一，识别区据此重读服务端的识别。
  const [identificationRevision, setIdentificationRevision] = useState(0);
  const manualSearch = useManualSearch({
    onOutcome: (outcome) => {
      if (outcome.kind === 'identified') setIdentificationRevision((n) => n + 1);
      if (outcome.kind === 'identified' || outcome.result.outcome === 'queued') void ctx.reload();
    },
  });
  // 搜索对象取上下文里已保存的系列与标签：锁定字段以保存过的为准，编辑器里没保存的切换不算。
  const { start: startSearch } = manualSearch;
  const startManualSearch = useCallback(
    (source: string) => {
      setScrapeMenuOpen(false);
      if (ctx.series) void startSearch({ series: ctx.series, tags: ctx.tags }, source);
    },
    [ctx.series, ctx.tags, startSearch],
  );
  const edit = useSeriesEdit(ctx);
  const metaReview = useSeriesMetadataReview(ctx);
  const relations = useSeriesRelations(ctx);
  const failedTasks = useSeriesFailedTasks(ctx);

  const [showCollectionModal, setShowCollectionModal] = useState(false);
  const [manualReorderOpen, setManualReorderOpen] = useState(false);
  const [sidePanelOpen, setSidePanelOpen] = useState(false);
  const [sidePanelTab, setSidePanelTab] = useState<SeriesSidePanelTab>('relations');

  // 自定义调序弹窗始终直接读取服务端规范书序（volumes / standaloneBooks），不受本地浏览排序影响。
  const manualReorderScopes = useMemo<SeriesManualBookOrderScope[]>(() => {
    const scopes: SeriesManualBookOrderScope[] = volumes.map((volume) => ({
      volume: volume.name,
      label: volume.name,
      books: volume.books,
    }));
    if (standaloneBooks.length > 0) {
      scopes.push({
        volume: '',
        label: t('series.content.standalone'),
        books: standaloneBooks,
      });
    }
    return scopes;
  }, [volumes, standaloneBooks, t]);

  const continueCta = useMemo(() => buildContinueCta(ctx.continueInfo, ctx.books), [ctx.continueInfo, ctx.books]);

  // 背景封面优先使用已有封面路径的书籍。不带 ?v=updated_at：那一列会因为一堆与封面无关的
  // 写入而变（例如 KOReader 重建索引回填的身份指纹），整库任一无关变更都会让这张大图重下。
  // 封面端点带弱 ETag 且是 must-revalidate，封面真变了浏览器自然拿到新图。
  const coverUrl = useMemo(() => {
    const b = ctx.books.find((book) => book.has_cover) || ctx.books[0];
    return b ? `/api/covers/${b.id}` : null;
  }, [ctx.books]);

  const handleBack = useBrowseBack(ctx.series?.library_id ? `/library/${ctx.series.library_id}` : '/');

  const { runBulk } = selection;
  const handleBulkMark = useCallback(
    (isRead: boolean) => runBulk((ids) => progress.bulkUpdate(isRead, ids)),
    [runBulk, progress],
  );

  const handleQuickToggleBookRead = useCallback(
    (book: BookView, makeRead: boolean) => {
      void progress.quickToggleBook(book.id, makeRead);
    },
    [progress],
  );

  const handleQuickToggleVolumeRead = useCallback(
    (volume: { books: BookView[] }, makeRead: boolean) => {
      void progress.bulkUpdate(makeRead, volume.books.map((b) => b.id));
    },
    [progress],
  );

  const handleExportBookComicInfo = useCallback((book: BookView) => {
    window.location.href = `/api/books/${book.id}/comicinfo.xml`;
  }, []);

  const handleCopyBookPath = useCallback(
    async (book: BookView) => {
      try {
        await navigator.clipboard.writeText(`book#${book.id} ${book.name}`);
        showToast(t('series.book.pathCopied'), 'success');
      } catch {
        showToast(t(copyFailureKey('series.book.copyPathFailed')), 'error');
      }
    },
    [showToast, t],
  );

  const taskTypeLabel = useCallback(
    (type: string) => {
      switch (type) {
        case 'scan_series':
          return t('task.type.scan_series');
        case 'scrape':
          return t('task.type.scrape');
        default:
          return type;
      }
    },
    [t],
  );

  const openSidePanel = useCallback((tab: SeriesSidePanelTab) => {
    setSidePanelTab(tab);
    setSidePanelOpen(true);
  }, []);

  const pendingMetadataCount = ctx.metadataReviews.length;
  const failedTaskCount = ctx.failedTasks.length;

  if (ctx.loading && !ctx.series) {
    return (
      <div className="text-center py-20 text-gray-500 animate-pulse">{t('series.content.loading')}</div>
    );
  }

  // 主数据加载失败（非加载中且无 series）：给出错误 + 重试，而非把 null series 传给整页导致破损。
  if (!ctx.series) {
    return (
      <div className="text-center py-20">
        <p className="text-sm text-red-400">
          {t('series.content.loadFailed')}
          {ctx.error ? `：${ctx.error}` : ''}
        </p>
        <button
          type="button"
          onClick={ctx.retry}
          className="mt-3 inline-flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-sm text-red-400 transition-colors hover:bg-red-500/20"
        >
          {t('common.retry')}
        </button>
        <Link className="ml-4 text-komgaPrimary hover:underline" to="/libraries">{t('navigation.browse')}</Link>
      </div>
    );
  }

  const orderControls = (
    <>
      <SeriesBrowseOrderControl
        order={browseOrder.order}
        onFieldChange={browseOrder.setField}
        onToggleDir={browseOrder.toggleDir}
      />
      <SeriesBookOrderControl
        mode={ctx.series.book_sort_mode}
        busy={bookOrder.isUpdating}
        onChangeMode={bookOrder.setMode}
        onOpenManualReorder={() => setManualReorderOpen(true)}
      />
    </>
  );

  return (
    <div className="relative min-h-dvh">
      {actions.pending && (
        <ConfirmDialog
          wrapTitle
          open
          title={t(actions.pending.series ? 'series.book.seriesScope' : 'series.book.singleScope')}
          confirmLabel={t('series.book.confirmWrite')}
          tone="danger"
          onClose={actions.cancelWrite}
          onConfirm={actions.confirmWrite}
        >
          <p className="text-sm text-gray-300">{t(actions.pending.series ? 'series.header.writeComicInfoConfirm' : 'series.book.writeComicInfoConfirm')}</p>
          <p className="mt-4 font-semibold">{t('common.books', { count: actions.pending.books.length })}</p>
          <ul className="mt-2 space-y-1 break-all text-sm">
            {actions.pending.books.map(book => (
              <li key={book.id}>{[book.volume, book.name].filter(Boolean).join(' / ')} · #{book.id}</li>
            ))}
          </ul>
        </ConfirmDialog>
      )}
      {coverUrl && (
        <>
          <div className="fixed inset-0 z-0 bg-gray-950 pointer-events-none" />
          <div
            className="fixed inset-0 z-0 bg-cover bg-position-[center_top] bg-no-repeat blur-[80px] opacity-50 transform scale-110 pointer-events-none saturate-150"
            style={{ backgroundImage: `url("${coverUrl}")` }}
          />
          <div className="fixed inset-0 z-0 bg-linear-to-t from-gray-950 via-gray-950/80 to-transparent pointer-events-none" />
          <div className="fixed inset-0 z-0 bg-linear-to-b from-gray-950/60 via-transparent to-transparent pointer-events-none" />
        </>
      )}

      <div className="page-content relative z-10 py-4 sm:py-6 lg:py-10">
        <SeriesHeroBar
          series={ctx.series}
          authors={ctx.authors}
          continueInfo={ctx.continueInfo}
          continueCta={continueCta}
          books={ctx.books}
          volumeCount={volumes.length}
          standaloneCount={standaloneBooks.length}
          coverUrl={coverUrl}
          onBack={handleBack}
          selectionToggle={current === 'contents' && ctx.books.length ? {
            isSelectionMode: selection.isSelectionMode,
            toggle: selection.toggleSelectionMode,
          } : undefined}
          rightSlot={
            <SeriesQuickActions
              onEdit={() => edit.setIsEditing(true)}
              onAddToCollection={() => setShowCollectionModal(true)}
              onExportComicInfo={() => {
                if (seriesId) window.location.href = `/api/series/${seriesId}/comicinfo.zip`;
              }}
              onWriteComicInfo={actions.writeSeriesComicInfo}
              onOpenDirectory={actions.openDirectory}
              onRescan={actions.rescan}
              onScrape={startManualSearch}
              providers={scrapeProviders}
              scrapeMenuOpen={scrapeMenuOpen}
              onToggleScrapeMenu={() => setScrapeMenuOpen((v) => !v)}
              onCloseScrapeMenu={() => setScrapeMenuOpen(false)}
              isOpeningDirectory={actions.isOpeningDirectory}
              isRescanning={actions.isRescanning}
              isScraping={manualSearch.busy}
            />
          }
          badgeSlot={
            <>
              <PersonalFavorite series={ctx.series} labeled />
              {!isAdmin && ctx.series.is_favorite && <span className="text-sm text-amber-400">{t('series.header.siteFavorite')}</span>}
              {isAdmin && (
                <>
                  <button
                    className="rounded-xl bg-white/10 px-3 py-2 text-sm text-white aria-pressed:bg-komgaPrimary"
                    aria-pressed={ctx.series.is_favorite}
                    disabled={savingFavorite}
                    onClick={async () => {
                      if (!ctx.series) return;
                      const body = { series_ids: [ctx.series.id], is_favorite: !ctx.series.is_favorite };
                      setSavingFavorite(true);
                      const result = await ctx.command(signal => sendJSON('POST', '/api/series/bulk-update', { body, signal }), {
                        invalidates: { seriesId },
                        onError: error => showToast(getApiErrorMessage(error, t('home.bulkFavoriteFailed')), 'error'),
                      });
                      if (result.status !== 'void') setSavingFavorite(false);
                    }}
                  >
                    {t('series.header.siteFavorite')}
                  </button>
                  <SeriesIdentificationBadge seriesId={ctx.series.id} onOpen={() => openSidePanel('identification')} />
                </>
              )}
              <SeriesListAction seriesId={ctx.series.id} />
              <SeriesSidePanelBadge
                pendingMetadata={pendingMetadataCount}
                failedCount={failedTaskCount}
                onClick={() => openSidePanel(failedTaskCount > 0 ? 'failed' : pendingMetadataCount > 0 ? 'metadata' : 'relations')}
              />
            </>
          }
        />

        <div className="mb-6 flex flex-wrap gap-2 border-b border-white/10 pb-3">
          {(['contents', 'related', 'details'] as const).map(key => (
            <button
              key={key}
              aria-pressed={current === key}
              disabled={selection.isSelectionMode}
              className="rounded-xl px-3 py-2 text-sm font-semibold text-gray-300 hover:bg-white/10 aria-pressed:bg-komgaPrimary aria-pressed:text-white"
              onClick={() => {
                const next = new URLSearchParams(params);
                if (key === 'contents') next.delete('section');
                else next.set('section', key);
                setParams(next, { replace: true });
              }}
            >
              {t('series.section.' + key)}
            </button>
          ))}
        </div>
        {current === 'related' ? (
          <>
            <div className="flex flex-wrap gap-3">
              {ctx.relations.map(relation => (
                <Link key={relation.id} to={`/series/${relation.target_series_id}`}
                  className="rounded-xl border border-white/10 bg-gray-950/50 p-4 text-white hover:border-komgaPrimary [overflow-wrap:anywhere]">
                  <span className="mr-3 text-sm text-komgaPrimary">{t('series.relations.type.' + relation.relation_type)}</span>
                  {relation.target_series_name}
                </Link>
              ))}
              {!ctx.relations.length && <p className="text-gray-400">{t('series.relations.emptyReadOnly')}</p>}
            </div>
            <SeriesFranchiseView seriesId={Number(seriesId)} />
          </>
        ) : current === 'details' ? (
          <SeriesDetails series={ctx.series} tags={ctx.tags} authors={ctx.authors} links={ctx.links} />
        ) : ctx.books.length === 0 ? (
          <div className="rounded-4xl border border-white/5 bg-gray-950/40 backdrop-blur-xl p-16 text-center text-gray-400 shadow-2xl">
            <BookImage className="mx-auto w-16 h-16 text-gray-600 mb-6 opacity-60 drop-shadow-md" />
            <h3 className="text-xl font-bold text-gray-200">{t('series.content.empty')}</h3>
          </div>
        ) : (
          <div className="space-y-8 pb-20">
            <fieldset disabled={selection.isSelectionMode} className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-gray-200 disabled:opacity-60">
              <input
                data-page-search
                type="search"
                className="min-w-0 grow basis-full sm:basis-64 rounded-xl border border-white/10 bg-gray-950/50 px-4 py-2 text-white"
                aria-label={t('series.directory.search')}
                placeholder={t('series.directory.search')}
                value={directory.query}
                onChange={event => directory.update(event.target.value)}
              />
              {directory.ranges.length > 1 && (
                <select
                  aria-label={t('series.directory.range')}
                  className="rounded-xl border border-white/10 bg-gray-900 px-3 py-2"
                  value={directory.segment}
                  onChange={event => directory.update(directory.query, Number(event.target.value))}
                >
                  {directory.ranges.map((label, i) => <option key={i} value={i}>{label}</option>)}
                </select>
              )}
              <button className="rounded-xl bg-white/5 px-3 py-2 hover:bg-white/10"
                onClick={() => directory.locate(ctx.continueInfo?.last_read_book_id, t('series.directory.noHistory'), t('series.directory.missing'))}>
                {t('series.directory.last')}
              </button>
              <button className="rounded-xl bg-white/5 px-3 py-2 hover:bg-white/10"
                onClick={() => directory.locate(ctx.continueInfo?.next_unread_book_id, t('series.directory.complete'), t('series.directory.missing'))}>
                {t('series.directory.first')}
              </button>
            </fieldset>
            {directory.notice && <p role="status">{directory.notice}</p>}
            {term && !displayedStandaloneBooks.length && <p role="status">{t('series.directory.empty')}</p>}
            {activeVolumeName ? (
              <div className="space-y-4">
                {!volumes.some(volume => volume.name === activeVolumeName) && <p role="alert">{t('series.directory.volumeMissing')}</p>}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-4">
                    <button
                      aria-label={t('series.directory.back')}
                      onClick={() => directory.openVolume(null)}
                      className="p-2 rounded-full bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white transition-colors border border-white/5 shadow-xs"
                    >
                      <ArrowLeft className="w-5 h-5" />
                    </button>
                    <h3 className="text-lg font-bold text-white flex items-center gap-2 [overflow-wrap:anywhere]">
                      <FolderOpen className="w-5 h-5 text-komgaPrimary" />
                      {activeVolumeName}
                    </h3>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {orderControls}
                  </div>
                </div>
                <SeriesBookGrid
                  books={activeVolumeBooks}
                  isSelectionMode={selection.isSelectionMode}
                  selectedBooks={selection.selectedBooks}
                  onCardClick={(b) => selection.toggleBook(b.id)}
                  onQuickToggleRead={handleQuickToggleBookRead}
                  onExportComicInfo={handleExportBookComicInfo}
                  onWriteComicInfo={actions.writeBookComicInfo}
                  onCopyPath={handleCopyBookPath}
                />
              </div>
            ) : (
              <>
                {displayedVolumes.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3 mb-4 ml-1">
                      <h3 className="text-sm font-extrabold text-white tracking-widest uppercase flex items-center gap-2 drop-shadow-md">
                        <FolderOpen className="w-5 h-5 text-komgaPrimary drop-shadow-[0_0_8px_rgba(var(--rgb-komga-primary),0.5)]" />
                        {t('series.content.volumes')}
                      </h3>
                      <div className="flex flex-wrap items-center gap-2">
                        {orderControls}
                        <div className="flex items-center gap-1 bg-black/40 rounded-lg p-1 border border-white/5 shadow-inner">
                          <button
                            aria-label={t('library.view.list')}
                            onClick={() => handleVolumeViewModeChange('accordion')}
                            className={`p-1.5 rounded-md transition-all ${
                              volumeViewMode === 'accordion' ? 'bg-white/10 text-komgaPrimary shadow-xs' : 'text-gray-500 hover:text-gray-300'
                            }`}
                          >
                            <List className="w-4 h-4" />
                          </button>
                          <button
                            aria-label={t('library.view.grid')}
                            onClick={() => handleVolumeViewModeChange('grid')}
                            className={`p-1.5 rounded-md transition-all ${
                              volumeViewMode === 'grid' ? 'bg-white/10 text-komgaPrimary shadow-xs' : 'text-gray-500 hover:text-gray-300'
                            }`}
                          >
                            <Grid className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {volumeViewMode === 'accordion' ? (
                      <SeriesVolumeAccordion
                        volumes={displayedVolumes}
                        isOpen={openVolumes.isOpen}
                        onToggle={openVolumes.toggle}
                        isSelectionMode={selection.isSelectionMode}
                        selectedVolumes={selection.selectedVolumes}
                        selectedBooks={selection.selectedBooks}
                        onToggleVolumeSelection={selection.toggleVolume}
                        onCardClick={(b) => selection.toggleBook(b.id)}
                        onQuickToggleVolumeRead={handleQuickToggleVolumeRead}
                        onQuickToggleBookRead={handleQuickToggleBookRead}
                        onExportComicInfo={handleExportBookComicInfo}
                        onWriteComicInfo={actions.writeBookComicInfo}
                        onCopyPath={handleCopyBookPath}
                        seriesUpdatedAt={ctx.series?.updated_at}
                      />
                    ) : (
                      <SeriesVolumeGrid
                        volumes={displayedVolumes}
                        isSelectionMode={selection.isSelectionMode}
                        selectedVolumes={selection.selectedVolumes}
                        onToggleVolumeSelection={selection.toggleVolume}
                        onCardClick={directory.openVolume}
                        onQuickToggleVolumeRead={handleQuickToggleVolumeRead}
                        seriesUpdatedAt={ctx.series?.updated_at}
                      />
                    )}
                  </div>
                )}
                
                {displayedStandaloneBooks.length > 0 && (
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-3 mb-4 ml-1">
                      <h3 className="text-sm font-extrabold text-white tracking-widest uppercase flex items-center gap-2 drop-shadow-md">
                        <BookImage className="w-5 h-5 text-cyan-400 drop-shadow-[0_0_8px_rgba(34,211,238,0.5)]" />
                        {term ? t('series.directory.results') : t('series.content.standalone')}
                      </h3>
                      {(term || volumes.length === 0) && (
                        <div className="flex flex-wrap items-center gap-2">
                          {orderControls}
                        </div>
                      )}
                    </div>
                    <SeriesBookGrid
                      books={displayedStandaloneBooks}
                      showVolume={!!term}
                      isSelectionMode={selection.isSelectionMode}
                      selectedBooks={selection.selectedBooks}
                      onCardClick={(b) => selection.toggleBook(b.id)}
                      onQuickToggleRead={handleQuickToggleBookRead}
                      onExportComicInfo={handleExportBookComicInfo}
                      onWriteComicInfo={actions.writeBookComicInfo}
                      onCopyPath={handleCopyBookPath}
                    />
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      <SeriesSelectionBar
        visible={selection.isSelectionMode}
        selectedCount={selection.selectedCount}
        allSelected={selection.allSelected}
        onSelectAllOrNone={selection.selectAllOrNone}
        onMarkRead={() => handleBulkMark(true)}
        onMarkUnread={() => handleBulkMark(false)}
        busy={progress.busy}
      />

      <SeriesSidePanel
        open={sidePanelOpen}
        onClose={() => setSidePanelOpen(false)}
        seriesId={Number(seriesId)}
        activeTab={sidePanelTab}
        onTabChange={setSidePanelTab}
        relations={ctx.relations}
        relationCandidates={relations.relationCandidates}
        relationType={relations.relationType}
        relationSearch={relations.relationSearch}
        selectedTargetId={relations.selectedTargetId}
        isAddingRelation={relations.isAdding}
        isLoadingCandidates={relations.isLoadingCandidates}
        onRelationTypeChange={relations.setRelationType}
        onRelationSearchChange={relations.onSearchChange}
        onSelectTarget={relations.onSelectTarget}
        onAddRelation={relations.addRelation}
        onUpdateRelation={relations.updateRelation}
        onDeleteRelation={relations.deleteRelation}
        metadataReviews={ctx.metadataReviews}
        metadataProvenance={ctx.metadataProvenance}
        busyMetadataReviewId={metaReview.busyMetadataReviewId}
        onApplyMetadataReview={metaReview.apply}
        onRejectMetadataReview={metaReview.reject}
        failedTasks={ctx.failedTasks}
        retryingTaskId={failedTasks.retryingTaskId}
        onRetryFailedTask={failedTasks.retry}
        taskTypeLabel={taskTypeLabel}
        onReplaceIdentification={startManualSearch}
        replaceableSources={replaceableSources}
        identificationRevision={identificationRevision}
      />

      <SeriesMetadataEditorModal
        open={edit.isEditing}
        allTags={edit.allTags}
        allAuthors={edit.allAuthors}
        editForm={edit.editForm}
        lockedFields={edit.lockedFields}
        conflict={edit.hasConflict}
        onClose={() => edit.setIsEditing(false)}
        onSave={edit.save}
        onToggleLock={edit.toggleLock}
        onFormChange={edit.onFormChange}
      />

      <SeriesSearchModal
        session={manualSearch}
        providerLabel={scrapeProviders.find((p) => p.id === manualSearch.source)?.name ?? manualSearch.source}
      />

      <SeriesManualBookOrderModal
        open={manualReorderOpen}
        scopes={manualReorderScopes}
        initialVolume={activeVolumeName}
        busy={bookOrder.isUpdating}
        onClose={() => setManualReorderOpen(false)}
        onSave={bookOrder.saveManualOrder}
        onReset={bookOrder.resetManualOrder}
      />

      {showCollectionModal && seriesId && (
        <AddToCollectionModal
          seriesIds={[Number(seriesId)]}
          onClose={() => setShowCollectionModal(false)}
          onSuccess={() => showToast(t('series.toast.addedToCollection'), 'success')}
        />
      )}
    </div>
  );
}
