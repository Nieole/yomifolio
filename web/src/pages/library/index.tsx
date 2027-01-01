import { validCatalogueLink } from './catalogueLink';
import { ModalShell } from '../../components/ui/ModalShell';
import { modalPrimaryButtonClass } from '../../components/ui/modalStyles';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFolderMode } from './hooks/useFolderMode';
import { FolderBrowser } from './FolderBrowser';
import type { LayoutOutletContext } from '../../components/layout/types';
import { Link, useOutletContext, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { useAuth } from '../../auth/AuthProvider';
import AddToCollectionModal from '../../components/AddToCollectionModal';
import BulkEditSeriesModal from '../../components/BulkEditSeriesModal';
import { useToast } from '../../components/ToastProvider';
import { useI18n } from '../../i18n/LocaleProvider';

import { LibraryFilterBar } from './LibraryFilterBar';
import { LibraryGrid } from './LibraryGrid';
import { BookBrowser } from './BookBrowser';
import { LibraryHeader } from './LibraryHeader';
import { LibraryPagination } from './LibraryPagination';
import { LibrarySavedViews } from './LibrarySavedViews';
import { LibrarySelectionBar } from './LibrarySelectionBar';
import { ExternalLibraryDrawer } from './ExternalLibraryDrawer';
import { TransferConfirmModal } from './TransferConfirmModal';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import { getApiErrorMessage, sendJSON } from '../../api/http';
import type { SeriesContinue, SeriesListItem } from '../../api/generated';
import { useLibraryViewMode } from './hooks/useLibraryViewMode';
import { hasAdvancedFilters, viewOf } from './hooks/libraryQuery';
import { useLibraryBrowseQuery } from './hooks/useLibraryBrowseQuery';
import { useScrapeProviders } from '../../hooks/useScrapeProviders';
import { searchConditions } from './hooks/useLibrarySeries';
import { useLibrarySelection } from './hooks/useLibrarySelection';
import { useLibraryKeyboard } from './hooks/useLibraryKeyboard';
import { useExternalLibrary } from '../../features/external-library/useExternalLibrary';
import { useManualSearch } from '../../features/manual-search/useManualSearch';
import { SeriesSearchModal } from '../series-detail/SeriesSearchModal';
import { useSmartFilters } from './hooks/useSmartFilters';
import { smartFilterView } from './hooks/smartFilterNormalize';
import { useLibraryFilterOptions } from './hooks/useLibraryFilterOptions';
import { useLibraryCardActions } from './hooks/useLibraryCardActions';
import { useLibraryTransfer } from '../../features/external-library/useLibraryTransfer';


const ALL_STATUSES = ['completed', 'ongoing', 'cancelled', 'hiatus'];

export default function LibraryPage({ allManga = false }: { allManga?: boolean }) {
  const { libId } = useParams<{ libId: string }>();
  const [params] = useSearchParams();
  const scope = allManga ? params.get('libraryId') ?? '0' : libId;
  const folders = useFolderMode(scope ?? '');
  const { t } = useI18n();
  if (!scope || !Number.isSafeInteger(Number(scope)) || !/^(0|[1-9]\d*)$/.test(scope) || (!allManga && scope === '0')) {
    return <Link to="/libraries">{t('navigation.browse')}</Link>;
  }
  if (((!allManga && folders) || (allManga && params.get('view') === 'books')) && !validCatalogueLink(params, !allManga)) {
    return <p role="alert"><span>{t('navigation.unknown')}</span> <Link to="/libraries">{t('navigation.browse')}</Link></p>;
  }
  if (!allManga && folders) return <FolderBrowser key={scope + params.toString()} id={scope} />;
  if (allManga && params.get('view') === 'books') return <BookBrowser libId={scope} />;
  return <SeriesBrowser key={scope + ':' + (params.get('recent') ?? '')} libId={scope} allManga={allManga} />;
}

function SeriesBrowser({ libId, allManga }: { libId: string; allManga: boolean }) {
  const [params, setParams] = useSearchParams();
  const layout = useOutletContext<LayoutOutletContext | null>();
  const sources = useMemo(() => allManga
    ? new Map(layout?.libraries.map(lib => [lib.id, lib.name]))
    : undefined, [allManga, layout?.libraries]);
  function selectLibrary(value: string) {
    if (!changeConditions()) return;
    const next = new URLSearchParams(params);
    if (value === '0') next.delete('libraryId');
    else next.set('libraryId', value);
    next.delete('page');
    setParams(next);
  }

  const { showToast } = useToast();
  const { t } = useI18n();
  const { isAdmin } = useAuth();
  const scan = layout?.scanLibrary;

  // 浏览查询持有筛选、排序、分页、关键词与它们在 URL 和本地存档里的样子，连同取回来的列表；页面只负责编排。
  const browse = useLibraryBrowseQuery({ libId, allManga, canFilterIdentification: isAdmin });
  const { query, goToPage } = browse;
  const { activeTag, activeAuthor, activeStatus, activeIdentification, activeLetter, advanced, sortByField, sortDir, keyword, page, pageSize, paginationMode } = query;
  const scrapeProviders = useScrapeProviders();

  const [viewMode, setViewMode] = useLibraryViewMode();

  const externalDrawerOpen = isAdmin && !allManga && params.get('external') === '1';
  function setExternalDrawerOpen(open: boolean) {
    const next = new URLSearchParams(params);
    if (open) next.set('external', '1');
    else next.delete('external');
    setParams(next, { replace: true });
  }
  const [showCollectionModal, setShowCollectionModal] = useState(false);
  const [showBulkEditModal, setShowBulkEditModal] = useState(false);

  const showError = useCallback((messageKey: string) => showToast(t(messageKey), 'error'), [showToast, t]);

  const { allSeries, emptyLibrary, totalSeries, loading, error: seriesError, refreshLoadedSeries, retry: retrySeries, patchSeries } = browse.result;

  // ===== 选择 =====
  const selection = useLibrarySelection({
    allSeries: allSeries,
    libraryId: Number(libId),
    onChanged: refreshLoadedSeries,
    onError: showError,
  });

  const [preview, setPreview] = useState<{ label: string; ids: number[]; apply: () => Promise<void> }>();
  const [applying, setApplying] = useState(false);
  function confirmSelection(label: string, apply: (ids: number[]) => Promise<void>) {
    const ids = [...selection.selectedSeries];
    setPreview({ label, ids, apply: () => apply(ids) });
  }
  const report = selection.report;
  const previewDescription = preview && [
    libId === '0' ? t('bulkEdit.all') : t('bulkEdit.library', { id: libId }),
    t('home.selection.selectedCount', { count: preview.ids.length }),
  ].join(' · ');
  function closePreview() {
    selection.dismissReport();
    setPreview(undefined);
  }

  function changeConditions() {
    if (selection.selectedSeries.length && !window.confirm(t('home.selection.discard', { count: selection.selectedSeries.length }))) return false;
    selection.clearSelection();
    return true;
  }

  function update(patch: Parameters<typeof browse.update>[0]) {
    if (Object.keys(patch).some(key => !['pageSize', 'paginationMode', 'sortDir', 'sortByField'].includes(key)) && !changeConditions()) return;
    browse.update(patch);
  }

  // ===== 外部库 =====
  const allSeriesIds = useMemo(() => allSeries.map((s) => s.id), [allSeries]);
  const externalLib = useExternalLibrary({ libId: allManga ? undefined : libId, allSeriesIds, onError: showError });

  // ===== 智能筛选 =====
  // 智能筛选保存的是一组业务视图快照：视图有哪些维度、怎么存怎么还原由 smartFilterNormalize 一侧回答，页面只负责接线与提示。
  const smartFilters = useSmartFilters({
    libId: allManga ? undefined : libId,
    onSaved: () => showToast(t('home.smartFilters.saved'), 'success'),
    onError: showError,
    onApplied: (filter) => {
      if (!changeConditions()) return;
      browse.applyView(smartFilterView(filter));
      if (filter.id !== 'reset') {
        showToast(t('home.smartFilters.applied', { name: filter.name }), 'success');
      }
    },
  });

  const loadShelves = smartFilters.ensureLoaded;
  useEffect(() => { loadShelves(); }, [loadShelves]);

  const hasAnyFilter =
    Boolean(activeTag || activeAuthor || activeStatus || (isAdmin && activeIdentification) || activeLetter || keyword.trim()) || hasAdvancedFilters(advanced);

  const smartFilterChips = useMemo(() => {
    const chips: string[] = [];
    chips.push(t('home.smartFilters.chipSort', {
      field: t(`home.toolbar.sort.${sortByField}`),
      dir: t(sortDir === 'asc' ? 'home.smartFilters.dir.asc' : 'home.smartFilters.dir.desc'),
    }));
    chips.push(t('home.smartFilters.chipPageSize', { count: pageSize }));
    return chips;
  }, [pageSize, sortByField, sortDir, t]);

  // ===== filter options =====
  const { allTags, allAuthors, filterOptionsLoading, loadFilterOptions, searchTagOptions, searchAuthorOptions } =
    useLibraryFilterOptions({ activeTag, activeAuthor });

  // ===== 卡片操作 =====
  const navigate = useNavigate();
  const reading = useLatestRequest({ scope: useLocation().search });
  const openReader = useCallback((series: SeriesListItem) => {
    void reading.run(signal => sendJSON<SeriesContinue>('GET', `/api/series/${series.id}/continue`, { signal }), {
      onSuccess: info => {
        const bookId = info.next_unread_book_id || info.last_read_book_id;
        if (bookId) navigate(`/reader/${bookId}`);
        else showToast(t('series.content.loadFailed'), 'error');
      },
      onError: error => showToast(getApiErrorMessage(error, t('series.content.loadFailed')), 'error'),
    });
  }, [navigate, reading, showToast, t]);

  const { rescanningId, handleCardClick, handleToggleFavorite, handleRescanSeries } = useLibraryCardActions({
    toggleSelectSeries: selection.toggleSelectSeries,
    patchSeries,
    showToast,
    t,
  });

  // ===== 手动搜索 =====
  // 搜索对象就是卡片上的系列摘要，锁定字段取它已保存的值，标签由会话补拉。记下识别或提案入队之后刷新已加载的系列。
  const manualSearch = useManualSearch({
    onOutcome: (outcome) => {
      if (outcome.kind === 'identified' || outcome.result.outcome === 'queued') refreshLoadedSeries();
    },
  });
  // 最近一次从卡片发起手动搜索的系列：会话忙着时，这张卡片的刮削按钮停用。
  const [searchedSeriesId, setSearchedSeriesId] = useState<number | null>(null);

  // 稳定化传给 LibraryCard 的刮削菜单回调，配合 LibraryCard 的 React.memo，避免库页（扫描/刷新期）
  // 重渲染时大量卡片跟着重算：只依赖会话里稳定的 start，不依赖每次渲染都会变的整个会话对象。
  const { start: startSearch } = manualSearch;
  const handleChooseScrapeProvider = useCallback(
    (s: SeriesListItem, source: string) => {
      setSearchedSeriesId(s.id);
      void startSearch({ series: s }, source);
    },
    [startSearch],
  );

  // ===== 转移 =====
  const transfer = useLibraryTransfer({
    externalSession: externalLib.externalSession,
    externalSeriesMap: externalLib.externalSeriesMap,
    allSeries,
    selectedSeries: selection.selectedSeries,
    queryExternalSeriesStatus: externalLib.queryExternalSeriesStatus,
    startExternalTransfer: externalLib.startExternalTransfer,
    clearSelection: selection.clearSelection,
    showError,
    showToast,
    t,
  });

  // ===== 外部访问 series visibility 摘要 =====
  const externalVisibilitySummary = useMemo(() => {
    const summary = { complete: 0, partial: 0, missing: 0 };
    allSeriesIds.forEach((id) => {
      const status = externalLib.externalSeriesMap[id];
      if (!status) {
        summary.missing += 1;
        return;
      }
      summary[status.external_sync_status] += 1;
    });
    return summary;
  }, [allSeriesIds, externalLib.externalSeriesMap]);

  // ===== 键盘 =====
  const totalPages = Math.max(1, Math.ceil(totalSeries / pageSize));
  const canPage = paginationMode === 'paged' && totalPages > 1;
  useLibraryKeyboard({
    onJumpFirst: canPage ? () => goToPage(1) : undefined,
    onJumpLast: canPage ? () => goToPage(totalPages) : undefined,
    onToggleSelection: selection.toggleSelectionMode,
    onEscape: () => {
      if (externalDrawerOpen) setExternalDrawerOpen(false);
      else if (selection.isSelectionMode) selection.clearSelection();
    },
  });

  if (emptyLibrary === 'missing' && seriesError === null && !loading) {
    return (
      <div className="text-center py-20 space-y-4">
        <p role="alert">{t('navigation.missing')}</p>
        <Link to="/libraries" className="text-komgaPrimary hover:underline">{t('navigation.browse')}</Link>
      </div>
    );
  }

  const hasMore = paginationMode === 'infinite' && !seriesError && allSeries.length < totalSeries;

  return (
    <div className={`px-4 sm:px-6 pt-6 ${selection.selectedSeries.length ? 'pb-96 sm:pb-64' : 'pb-6'}`}>
      {query.recent && <div className="mb-3 flex items-center gap-3">
        <h2 className="font-semibold">{t(`arrival.${query.recent}`)}</h2>
        <button className="p-2 text-sm text-komgaPrimary" onClick={() => update({ recent: undefined })}>{t('common.clear')}</button>
      </div>}
      <LibraryHeader
        libraryId={libId}
        onLibraryChange={allManga ? selectLibrary : undefined}
        totalSeries={totalSeries}
        hasSeries={allSeries.length > 0}
        isSelectionMode={selection.isSelectionMode}
        allCurrentPageSelected={selection.allCurrentPageSelected}
        selectedCount={selection.selectedSeries.length}
        loadedCount={allSeries.length}
        infinite={paginationMode === 'infinite'}
        selecting={selection.selecting}
        onSelectMatching={isAdmin ? () => selection.selectMatching(searchConditions(libId, { ...query, keyword: keyword.trim() })) : undefined}
        sortByField={sortByField}
        sortDir={sortDir}
        searchValue={keyword}
        externalSessionActive={Boolean(externalLib.externalSession)}
        canUseExternal={isAdmin && !allManga}
        viewMode={viewMode}
        onSearchChange={(value) => update({ keyword: value })}
        onToggleSelectionMode={selection.toggleSelectionMode}
        onToggleSelectCurrentPage={selection.toggleSelectCurrentPage}
        onSortFieldChange={(value) => update({ sortByField: value })}
        onToggleSortDir={() => update({ sortDir: sortDir === 'asc' ? 'desc' : 'asc' })}
        onOpenExternal={() => setExternalDrawerOpen(true)}
        onViewModeChange={setViewMode}
      />

      {!allManga && <LibrarySavedViews
        listError={smartFilters.listError}
        listState={smartFilters.listState}
        legacy={smartFilters.legacy}
        views={smartFilters.savedSmartFilters}
        hasAnyFilter={hasAnyFilter && !keyword.trim() && !activeIdentification}
        onSave={(name) => smartFilters.saveSmartFilter(name, viewOf(query))}
        onApply={smartFilters.applySmartFilter}
        onDelete={smartFilters.deleteSmartFilter}
        onRetry={smartFilters.ensureLoaded}
        canManage={isAdmin}
      />}

      <LibraryFilterBar
        allStatuses={ALL_STATUSES}
        allTags={allTags}
        allAuthors={allAuthors}
        activeStatus={activeStatus}
        activeTag={activeTag}
        activeAuthor={activeAuthor}
        activeLetter={activeLetter}
        advanced={advanced}
        filterOptionsLoading={filterOptionsLoading}
        smartFilterChips={smartFilterChips}
        hasAnyFilter={hasAnyFilter}
        onStatusChange={(value) => update({ activeStatus: value })}
        onTagChange={(value) => update({ activeTag: value })}
        onAuthorChange={(value) => update({ activeAuthor: value })}
        onLetterChange={(value) => update({ activeLetter: value })}
        onAdvancedChange={(patch) => update({ advanced: patch })}
        onResetFilters={() => { if (changeConditions()) browse.reset(); }}
        onFiltersOpen={loadFilterOptions}
        onTagSearch={searchTagOptions}
        onAuthorSearch={searchAuthorOptions}
        showIdentification={isAdmin}
        activeIdentification={activeIdentification}
        onIdentificationChange={(value) => update({ activeIdentification: value })}
      />

      {seriesError !== null && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-500">
          <span>
            {t('library.loadSeriesFailed')}
            {seriesError ? `：${seriesError}` : ''}
          </span>
          <button
            type="button"
            onClick={retrySeries}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-red-500 transition-colors hover:bg-red-500/20"
          >
            {t('common.retry')}
          </button>
        </div>
      )}

      {!loading && seriesError === null && !allSeries.length && (
        <div className="text-center py-20 space-y-4 text-gray-400">
          <p role="status">{t(emptyLibrary ? `navigation.${emptyLibrary}` : 'home.noMatches')}</p>
          {emptyLibrary && !isAdmin && emptyLibrary !== 'scanning' && <p>{t('navigation.contact')}</p>}
          <div className="flex flex-wrap justify-center gap-4 text-komgaPrimary">
            {page > 1 && <button onClick={() => goToPage(1)}>{t('navigation.firstPage')}</button>}
            {emptyLibrary && emptyLibrary !== 'scanning' && isAdmin && scan && (
              <button onClick={() => void scan(Number(libId)).then(refreshLoadedSeries)}>{t('navigation.scan')}</button>
            )}
            {emptyLibrary && <button onClick={retrySeries}>{t('navigation.refresh')}</button>}
            <Link to="/libraries" className="hover:underline">{t('navigation.browse')}</Link>
          </div>
        </div>
      )}

      <LibraryGrid
        sources={sources}
        series={allSeries}
        loading={loading}
        isSelectionMode={selection.isSelectionMode}
        selectedSeriesIds={selection.selectedSet}
        rescanningId={rescanningId}
        scrapingSeriesId={manualSearch.busy ? searchedSeriesId : null}
        externalSeriesMap={externalLib.externalSeriesMap}
        externalSessionActive={Boolean(externalLib.externalSession)}
        hasMore={hasMore}
        paginationMode={paginationMode}
        viewMode={viewMode}
        onRead={openReader}
        onCardClick={handleCardClick}
        onToggleFavorite={handleToggleFavorite}
        onRescan={handleRescanSeries}
        onChooseScrapeProvider={handleChooseScrapeProvider}
        scrapeProviders={scrapeProviders}
        canManage={isAdmin}
        onLoadMore={() => {
          if (paginationMode === 'infinite' && page < totalPages) goToPage(page + 1);
        }}
      />

      {paginationMode === 'paged' && totalSeries > 0 && (
        <LibraryPagination
          paginationMode={paginationMode}
          totalSeries={totalSeries}
          page={page}
          pageSize={pageSize}
          onChangePageSize={(value) => update({ pageSize: value })}
          onChangePage={goToPage}
          onTogglePaginationMode={() => update({ paginationMode: paginationMode === 'paged' ? 'infinite' : 'paged' })}
        />
      )}
      {paginationMode === 'infinite' && totalSeries > 0 && (
        <div className="mt-8 flex items-center justify-center gap-3 border-t border-gray-800 pt-6 text-xs text-gray-500">
          <span>{t('home.pagination.totalSeries', { count: totalSeries })}</span>
          <button
            onClick={() => update({ paginationMode: 'paged' })}
            className="rounded-md border border-gray-700 px-2 py-1 text-xs text-gray-300 hover:border-komgaPrimary hover:text-komgaPrimary transition-colors"
          >
            {t('library.pagination.switchToPaged')}
          </button>
        </div>
      )}

      {preview && (report ? (
        <ModalShell open size="compact" title={preview.label} description={previewDescription}
          onClose={closePreview} showCloseButton={false}
          footer={<button className={modalPrimaryButtonClass} onClick={closePreview}>{t('common.close')}</button>}
        >
          {report === 'unknown' ? t('bulkEdit.unknown') : (
            <div role="status">
              <p>{t('bulkEdit.saved')} {report.succeeded.length} · {t('bulkEdit.failures')} {report.failed.length} · {t('bulkEdit.skipped')} {report.skipped.length}</p>
              {report.rejection !== undefined && <p>{report.rejection || t('bulkEdit.rejected')}</p>}
              <div className="mt-3 max-h-48 space-y-2 overflow-auto break-words text-sm">
                {([
                  ['bulkEdit.saved', report.succeeded],
                  ['bulkEdit.failures', report.failed],
                  ['bulkEdit.skipped', report.skipped],
                  ['bulkEdit.partial', report.partial],
                ] as const).map(([key, ids]) => ids?.length
                  ? <p key={key}>{t(key)} {ids.map(id => '#' + id).join(', ')}</p>
                  : null)}
              </div>
              {!!report.partial?.length && <p>{t('bulkEdit.partialHint')}</p>}
              {!!report.failed.length && <p>{t('home.selection.retry')}</p>}
            </div>
          )}
        </ModalShell>
      ) : (
        <ConfirmDialog open title={preview.label} loading={applying} description={previewDescription}
          onClose={closePreview} confirmLabel={t('bulkEdit.apply')}
          onConfirm={async () => {
            setApplying(true);
            await preview.apply();
            setApplying(false);
          }}
        >
          <p className="max-h-32 overflow-auto break-words">{preview.ids.map(id => '#' + id).join(', ')}</p>
        </ConfirmDialog>
      ))}
      <LibrarySelectionBar
        visible={selection.isSelectionMode && !selection.selecting}
        infinite={paginationMode === 'infinite'}
        count={selection.selectedSeries.length}
        currentPageSelectedCount={selection.currentPageSelectedCount}
        bulkProgressUpdating={selection.bulkProgressUpdating}
        externalReady={externalLib.externalSession?.status === 'ready'}
        startingTransfer={externalLib.startingTransfer}
        onMarkFavorite={() => confirmSelection(t('home.selection.markFavorite'), ids => selection.bulkFavorite(true, ids))}
        onUnmarkFavorite={() => confirmSelection(t('home.selection.removeFavorite'), ids => selection.bulkFavorite(false, ids))}
        onAddToCollection={() => setShowCollectionModal(true)}
        onBulkEdit={() => setShowBulkEditModal(true)}
        onMarkRead={() => confirmSelection(t('home.selection.markRead'), ids => selection.bulkProgress(true, ids))}
        onMarkUnread={() => confirmSelection(t('home.selection.markUnread'), ids => selection.bulkProgress(false, ids))}
        onTransfer={transfer.requestTransfer}
        canManage={isAdmin}
      />

      <ExternalLibraryDrawer
        libraryName={layout?.libraries.find(lib => lib.id === Number(libId))?.name}
        open={externalDrawerOpen}
        onClose={() => setExternalDrawerOpen(false)}
        externalPath={externalLib.externalPath}
        externalIgnoreExtension={externalLib.externalIgnoreExtension}
        externalSession={externalLib.externalSession}
        startingExternalScan={externalLib.startingExternalScan}
        externalBrowsing={externalLib.externalBrowsing}
        externalBrowseCurrent={externalLib.externalBrowseCurrent}
        externalBrowseParent={externalLib.externalBrowseParent}
        externalBrowseDirs={externalLib.externalBrowseDirs}
        externalBrowseDrives={externalLib.externalBrowseDrives}
        recentExternalPaths={externalLib.recentExternalPaths}
        externalVisibilitySummary={externalVisibilitySummary}
        onChangePath={externalLib.setExternalPath}
        onToggleIgnoreExtension={externalLib.setExternalIgnoreExtension}
        onOpenBrowse={externalLib.openExternalDirectoryBrowser}
        onCloseBrowse={externalLib.closeExternalDirectoryBrowser}
        onChooseCurrentBrowse={externalLib.chooseCurrentExternalDirectory}
        onNavigateBrowse={externalLib.navigateExternalDirectoryBrowser}
        onStartScan={externalLib.startExternalLibraryScan}
        onClearSession={externalLib.clearExternalSession}
      />

      {showCollectionModal && selection.selectedSeries.length > 0 && (
        <AddToCollectionModal
          seriesIds={selection.selectedSeries}
          scope={libId}
          onClose={() => setShowCollectionModal(false)}
          onSuccess={({ added, existing, unavailable }) => {
            showToast(t('home.selection.collectionResult', { added, existing, unavailable }), unavailable ? 'error' : 'success');
            selection.clearSelection();
          }}
        />
      )}

      {showBulkEditModal && selection.selectedSeries.length > 0 && (
        <BulkEditSeriesModal
          seriesIds={selection.selectedSeries}
          scope={libId}
          libraryName={layout?.libraries.find(lib => lib.id === Number(libId))?.name}
          onClose={failed => {
            setShowBulkEditModal(false);
            if (failed) selection.keepFailed(failed);
          }}
          onError={(msg) => showToast(msg, 'error')}
          onSuccess={(updated) => {
            showToast(t('bulkEdit.success', { count: updated }), 'success');
            refreshLoadedSeries();
          }}
        />
      )}

      <TransferConfirmModal
        open={transfer.showTransferConfirmModal}
        onClose={transfer.closeTransferModal}
        selectedCount={selection.selectedSeries.length}
        externalPath={externalLib.externalSession?.external_path}
        summary={transfer.pendingTransferSummary}
        submitting={externalLib.startingTransfer}
        onConfirm={transfer.confirmTransfer}
      />

      <SeriesSearchModal
        session={manualSearch}
        providerLabel={scrapeProviders.find((p) => p.id === manualSearch.source)?.name ?? manualSearch.source}
      />
    </div>
  );
}
