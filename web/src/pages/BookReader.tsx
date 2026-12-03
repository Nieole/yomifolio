/**
 * 阅读器页面：阅读会话（useReadingSession）持有这本书，本文件只把它接到渲染层，外加书签、本书离线下载、阅读时长、
 * 返回与面板这些页面级的事。一次挂载就是一本书，换书是新的页面实例（mm-adr-0021）。
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { WebtoonReader, type WebtoonReaderHandle } from './book-reader/WebtoonReader';
import { PagedReader } from './book-reader/PagedReader';
import { ReaderHelpPanel } from './book-reader/ReaderHelpPanel';
import { ReaderImmersiveShell } from './book-reader/ReaderImmersiveShell';
import { ReaderProgressTray } from './book-reader/ReaderProgressTray';
import { ReaderSettingsDrawer } from './book-reader/ReaderSettingsDrawer';
import { ReaderErrorState, ReaderEyeProtectionOverlay, ReaderLoadingState } from './book-reader/ReaderStateViews';
import { ReaderTopBar } from './book-reader/ReaderTopBar';
import { useReaderBookmarks } from './book-reader/useReaderBookmarks';
import { useReaderImmersive } from './book-reader/useReaderImmersive';
import { useReaderKeyboardShortcuts } from './book-reader/useReaderKeyboardShortcuts';
import { useReaderOffline } from '../features/offline/useReaderOffline';
import { useReaderPointerDrag } from './book-reader/useReaderPointerDrag';
import { useReaderPreferences } from './book-reader/useReaderPreferences';
import { useReaderReadingTime } from './book-reader/useReaderReadingTime';
import { useReadingSession } from './book-reader/useReadingSession';
import { computeReaderBack } from './book-reader/readerNavigation';
import { pageIndexToNumber } from './book-reader/readerPageNavigation';
import { useI18n } from '../i18n/LocaleProvider';

export default function BookReader() {
    const { t } = useI18n();
    const { bookId = '' } = useParams();
    const navigate = useNavigate();
    const location = useLocation();
    // 进入阅读器时历史栈里是否还有站内来源页。location.key === 'default' 表示这是会话首个路由（深链/新标签直达）。
    // 在挂载时定格：阅读器内「打开下一本」用的是 replace（会换 location.key），不应改变此判断。
    const hadInAppHistoryRef = useRef(location.key !== 'default');

    // 阅读器偏好是跨书籍保留的设备配置，整份交给阅读会话与设置抽屉。
    const preferences = useReaderPreferences();
    const { readMode, readDirection, doublePage, scaleMode, imageFilter, autoCrop, readerImageFormat, readerImageQuality, eyeProtection } = preferences;
    const {
        loading, error, title, volume, pageIndex, pageCount, progress, destinations,
        next, prev, first, last, jumpToPage: jumpSessionToPage, reportVisiblePage, reportRenderedRange,
        pageImage, pageImageUrl,
    } = useReadingSession({ bookId, preferences });
    const webtoonReaderRef = useRef<WebtoonReaderHandle>(null);

    const [showSettings, setShowSettings] = useState(false);
    const [showHelp, setShowHelp] = useState(false);
    // 滑块与悬停是渲染层的事：拖动时先只动滑块，松手才跳页。
    const [sliderValue, setSliderValue] = useState(1);
    const [hoverPage, setHoverPage] = useState<number | null>(null);
    const [hoverX, setHoverX] = useState(0);
    const currentPageNumber = pageIndexToNumber(pageIndex);

    const {
        bookmarks,
        bookmarkNote,
        setBookmarkNote,
        savingBookmark,
        currentBookmark,
        saveBookmark: handleSaveBookmark,
        deleteBookmark: handleDeleteBookmark,
    } = useReaderBookmarks({ bookId, pageCount, currentPageNumber });
    const {
        offlineSupported,
        offlineStatus,
        offlineCaching,
        offlineDeleting,
        offlineCachedPages,
        offlineCacheError,
        cacheBookOffline: handleCacheBookOffline,
        deleteBookOffline: handleDeleteOfflineBook,
    } = useReaderOffline({
        bookId,
        bookTitle: title,
        pageCount,
        pageImageUrl,
        imageFilter,
        autoCrop,
        readerImageFormat,
        readerImageQuality,
        t,
    });
    // 统计每本书的活跃阅读时长（第 6 项）。仅登录用户会真正落库（后端按 currentUserID 判定）。
    useReaderReadingTime({ bookId });
    const {
        containerRef,
        isDragging,
        handleMouseDown,
        handleMouseLeave,
        handleMouseUp,
        handleMouseMove,
    } = useReaderPointerDrag();

    const handleBackToSeries = useCallback(() => {
        const action = computeReaderBack({
            seriesId: destinations.seriesId,
            bookVolume: volume,
            hasInAppHistory: hadInAppHistoryRef.current,
        });
        if (action.kind === 'history') {
            navigate(-1); // 浏览器回退，弹出阅读器这一条历史（修复「再返回又回到阅读器」）
        } else if (action.kind === 'series') {
            // 无站内历史（深链/刷新页）：用 replace 覆盖阅读器这一条，确保系列页后面不再残留阅读器，
            // 否则刷新后再返回又会退回阅读器。
            navigate(action.url, { replace: true });
        } else {
            navigate('/', { replace: true });
        }
    }, [navigate, destinations.seriesId, volume]);
    const toggleHelp = useCallback(() => {
        setShowHelp((value) => !value);
    }, []);
    // 条漫按下标滚动，跳页后要让它滚到那一页。
    const jumpToPage = useCallback((pageNumber: number) => {
        const index = jumpSessionToPage(pageNumber);
        if (readMode !== 'paged') webtoonReaderRef.current?.scrollToIndex(index);
    }, [jumpSessionToPage, readMode]);
    const handleWebtoonRenderedImageCountChange = useCallback((count: number) => {
        if (typeof window === 'undefined') return;
        window.dispatchEvent(new CustomEvent('manga-reader:webtoon-dom-images', {
            detail: {
                bookId,
                count,
                pageCount,
            },
        }));
    }, [bookId, pageCount]);

    const immersive = useReaderImmersive({
        forcedVisible: showSettings || showHelp,
    });

    // 滑块跟着当前页走（翻页、跳页、条漫滚动都会换当前页）。
    useEffect(() => {
        setSliderValue(pageIndexToNumber(pageIndex));
    }, [pageIndex]);

    useReaderKeyboardShortcuts({
        readMode,
        readDirection,
        activePageCount: pageCount,
        onNext: next,
        onPrev: prev,
        onFirstPage: first,
        onLastPage: last,
        onToggleHelp: toggleHelp,
        onSaveBookmark: handleSaveBookmark,
    });

    return (
        <div className="absolute inset-0 bg-komgaDark flex flex-col z-50 overflow-hidden">
            <div className="flex-1 w-full relative overflow-hidden ReaderScrollContainer">
                {eyeProtection && <ReaderEyeProtectionOverlay />}
                {loading ? (
                    <ReaderLoadingState />
                ) : error ? (
                    <ReaderErrorState
                        t={t}
                        message={error}
                        onRetry={() => window.location.reload()}
                        onBackToSeries={handleBackToSeries}
                    />
                ) : readMode === 'webtoon' ? (
                    <WebtoonReader
                        ref={webtoonReaderRef}
                        t={t}
                        pageCount={pageCount}
                        currentPageIndex={pageIndex}
                        pageImage={pageImage}
                        pageImageUrl={pageImageUrl}
                        imageFilter={imageFilter}
                        scaleMode={scaleMode}
                        doublePage={doublePage}
                        nextBookId={destinations.next?.id ?? null}
                        nextBookLabel={destinations.next?.title ?? null}
                        onVisiblePageChange={reportVisiblePage}
                        onRenderRangeChange={reportRenderedRange}
                        onRenderedImageCountChange={handleWebtoonRenderedImageCountChange}
                        onOpenNextBook={destinations.open}
                        onCenterTap={immersive.toggle}
                    />
                ) : (
                    <PagedReader
                        pageCount={pageCount}
                        currentPageIndex={pageIndex}
                        doublePage={doublePage}
                        readDirection={readDirection}
                        scaleMode={scaleMode}
                        imageFilter={imageFilter}
                        isDragging={isDragging}
                        containerRef={containerRef}
                        pageImage={pageImage}
                        onPrev={prev}
                        onNext={next}
                        onCenterTap={immersive.toggle}
                        onMouseDown={handleMouseDown}
                        onMouseLeave={handleMouseLeave}
                        onMouseUp={handleMouseUp}
                        onMouseMove={handleMouseMove}
                    />
                )}
                <ReaderImmersiveShell
                    visible={immersive.visible}
                    onEdgeReveal={immersive.show}
                    topBar={
                        <>
                            <ReaderTopBar
                                t={t}
                                bookTitle={title}
                                bookVolume={volume}
                                isBookmarked={Boolean(currentBookmark)}
                                savingBookmark={savingBookmark}
                                loading={loading}
                                showHelp={showHelp}
                                showSettings={showSettings}
                                progressStatus={progress.status}
                                allInVolume={destinations.allInVolume}
                                currentBookId={Number(bookId)}
                                currentPageNumber={currentPageNumber}
                                onOpenBook={destinations.open}
                                onBack={handleBackToSeries}
                                onSaveBookmark={handleSaveBookmark}
                                onToggleHelp={toggleHelp}
                                onToggleSettings={() => setShowSettings((value) => !value)}
                            />

                            {showHelp && <ReaderHelpPanel t={t} />}

                            {showSettings && (
                                <ReaderSettingsDrawer
                                    t={t}
                                    preferences={preferences}
                                    isOnline={progress.online}
                                    offlineSupported={offlineSupported}
                                    offlineStatus={offlineStatus}
                                    offlineCaching={offlineCaching}
                                    offlineDeleting={offlineDeleting}
                                    offlineCachedPages={offlineCachedPages}
                                    activePageCount={pageCount}
                                    offlineQueuedPage={progress.queuedPage}
                                    offlineCacheError={offlineCacheError}
                                    readerLoading={loading}
                                    onCacheBook={handleCacheBookOffline}
                                    onDeleteOfflineBook={handleDeleteOfflineBook}
                                    bookmarks={bookmarks}
                                    bookmarkNote={bookmarkNote}
                                    savingBookmark={savingBookmark}
                                    loading={loading}
                                    currentBookmark={currentBookmark}
                                    currentPageNumber={currentPageNumber}
                                    onBookmarkNoteChange={setBookmarkNote}
                                    onSaveBookmark={handleSaveBookmark}
                                    onDeleteBookmark={handleDeleteBookmark}
                                    onJumpToPage={jumpToPage}
                                />
                            )}
                        </>
                    }
                    tray={
                        <ReaderProgressTray
                            t={t}
                            readDirection={readDirection}
                            currentPageIndex={pageIndex}
                            pageCount={pageCount}
                            sliderValue={sliderValue}
                            hoverPage={hoverPage}
                            hoverX={hoverX}
                            prev={destinations.prev}
                            next={destinations.next}
                            onSliderChange={setSliderValue}
                            onHoverPageChange={setHoverPage}
                            onHoverXChange={setHoverX}
                            onCommitPage={jumpToPage}
                            onOpenBook={destinations.open}
                        />
                    }
                />
            </div>
        </div>
    );
}
